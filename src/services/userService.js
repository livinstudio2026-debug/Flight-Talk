// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import mongoose from 'mongoose';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import { AUDIT_ACTIONS, ROLES } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import RateLimit from '../models/RateLimit.js';
import { clearRateLimitPrefix } from '../lib/rateLimit.js';
import { MAX_FAILED_LOGINS } from '../lib/authConfig.js';
import { generateTemporaryPassword, hashPassword } from '../lib/password.js';
import { recordAudit } from './auditService.js';
import { cutOffUser } from './realtimeService.js';

const userNotFound = () => new ApiError(404, 'User not found');
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function rethrowDuplicate(error) {
  if (error?.code === 11000) {
    const field = Object.keys(error.keyPattern ?? error.keyValue ?? {})[0];
    if (field === 'employeeId') throw new ApiError(409, 'That employee ID is already in use');
    if (field === 'email') throw new ApiError(409, 'That email address is already in use');
    throw new ApiError(409, 'A user with those details already exists');
  }
  throw error;
}

async function findTarget(id) {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id) || !/^[a-f0-9]{24}$/i.test(id)) {
    throw userNotFound();
  }
  await connectDB();
  const user = await User.findById(id);
  if (!user) throw userNotFound();
  return user;
}

const revokeAllSessions = (userId) =>
  RefreshToken.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });

/** Clears every login throttle and IP lockout that belongs to one account. */
async function clearLoginLocks(target) {
  await Promise.all([
    clearRateLimitPrefix(`login:id:${target.employeeId}:`),
    clearRateLimitPrefix(`login:id:${target.email}:`),
    clearRateLimitPrefix(`login:lock:${target._id}:`),
  ]);
}

/** Ids (as strings) among `userIds` that currently have a live IP lockout. */
export async function findIpLockedUserIds(userIds) {
  if (userIds.length === 0) return new Set();
  await connectDB();
  const docs = await RateLimit.find({
    key: { $regex: `^login:lock:(${userIds.map(String).join('|')}):` },
    count: { $gte: MAX_FAILED_LOGINS },
    expiresAt: { $gt: new Date() },
  }).select('key');
  return new Set(docs.map((d) => d.key.split(':')[2]));
}

const activeManagerCount = () => User.countDocuments({ role: ROLES.MANAGER, isActive: true });

/** The system must always keep at least one active manager. */
async function assertAnotherActiveManager(target, message) {
  const others = await User.countDocuments({
    role: ROLES.MANAGER,
    isActive: true,
    _id: { $ne: target._id },
  });
  if (others === 0) throw new ApiError(409, message);
}

export async function createUser(actor, input) {
  await connectDB();
  const generated = input.temporaryPassword === undefined;
  const temporaryPassword = input.temporaryPassword ?? generateTemporaryPassword();

  let user;
  try {
    user = await User.create({
      name: input.name,
      employeeId: input.employeeId,
      email: input.email,
      role: input.role,
      department: input.department,
      passwordHash: await hashPassword(temporaryPassword),
      isActive: true,
      mustChangePassword: true,
    });
  } catch (error) {
    rethrowDuplicate(error);
  }

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.USER_CREATED,
    entity: 'User',
    entityId: user._id,
    metadata: { employeeId: user.employeeId, role: user.role },
  });
  return { user, temporaryPassword: generated ? temporaryPassword : undefined };
}

export async function listUsers({ role, search, active, page, limit }) {
  await connectDB();
  const filter = {};
  if (role) filter.role = role;
  if (active) filter.isActive = active === 'true';
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { employeeId: rx }, { email: rx }];
  }

  const [total, found] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);
  // Show "Locked" for either kind of lock (whole account, or a single IP that was locked out).
  const ipLocked = await findIpLockedUserIds(found.map((u) => u._id));
  const users = found.map((u) => {
    u.isIpLocked = ipLocked.has(String(u._id));
    return u;
  });
  return { users, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export const getUser = (id) => findTarget(id);

export async function updateUser(actor, id, patch) {
  const target = await findTarget(id);

  const changes = {};
  for (const key of ['name', 'email', 'role', 'department']) {
    if (patch[key] !== undefined && patch[key] !== target[key]) {
      changes[key] = { from: target[key], to: patch[key] };
    }
  }
  if (Object.keys(changes).length === 0) return target;

  const demotingManager =
    changes.role && target.role === ROLES.MANAGER && changes.role.to !== ROLES.MANAGER;
  if (demotingManager) {
    await assertAnotherActiveManager(target, 'The last active manager cannot be demoted');
  }

  const $set = Object.fromEntries(Object.entries(changes).map(([key, { to }]) => [key, to]));
  let updated;
  try {
    updated = await User.findByIdAndUpdate(
      target._id,
      { $set },
      { returnDocument: 'after', runValidators: true },
    );
  } catch (error) {
    rethrowDuplicate(error);
  }

  // Two managers demoting each other at the same instant: undo rather than leave none.
  if (demotingManager && (await activeManagerCount()) === 0) {
    await User.updateOne({ _id: target._id }, { $set: { role: ROLES.MANAGER } });
    throw new ApiError(409, 'The last active manager cannot be demoted');
  }

  // A role change can widen or narrow what they may subscribe to: re-authorize their live connections.
  if (changes.role) await cutOffUser(target._id);

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.USER_UPDATED,
    entity: 'User',
    entityId: target._id,
    metadata: { changes },
  });
  return updated;
}

export async function setUserStatus(actor, id, isActive) {
  const target = await findTarget(id);

  if (!isActive && String(target._id) === String(actor._id)) {
    throw new ApiError(400, 'You cannot deactivate your own account');
  }
  if (target.isActive === isActive) return target; // already in that state: nothing to do

  const deactivatingManager = !isActive && target.role === ROLES.MANAGER;
  if (deactivatingManager) {
    await assertAnotherActiveManager(target, 'The last active manager cannot be deactivated');
  }

  const $set = isActive
    ? { isActive: true, failedLoginAttempts: 0, lockUntil: null }
    : { isActive: false };
  const updated = await User.findByIdAndUpdate(target._id, { $set }, { returnDocument: 'after' });

  if (deactivatingManager && (await activeManagerCount()) === 0) {
    await User.updateOne({ _id: target._id }, { $set: { isActive: true } });
    throw new ApiError(409, 'The last active manager cannot be deactivated');
  }

  // Deactivation: access tokens die at once (isActive is checked on every request);
  // revoking refresh tokens stops any session from being renewed.
  if (!isActive) {
    await revokeAllSessions(target._id);
    await cutOffUser(target._id); // close their live connections too
  }

  await recordAudit({
    actorId: actor._id,
    action: isActive ? AUDIT_ACTIONS.USER_ACTIVATED : AUDIT_ACTIONS.USER_DEACTIVATED,
    entity: 'User',
    entityId: target._id,
    metadata: { employeeId: target.employeeId },
  });
  return updated;
}

export async function resetUserPassword(actor, id, { temporaryPassword: supplied } = {}) {
  const target = await findTarget(id);

  if (String(target._id) === String(actor._id)) {
    throw new ApiError(400, 'Use "Change password" to change your own password');
  }

  const generated = supplied === undefined;
  const temporaryPassword = supplied ?? generateTemporaryPassword();

  await User.updateOne(
    { _id: target._id },
    {
      $set: {
        passwordHash: await hashPassword(temporaryPassword),
        mustChangePassword: true,
        passwordChangedAt: new Date(), // invalidates access tokens issued before now
        failedLoginAttempts: 0,
        lockUntil: null,
      },
    },
  );
  await revokeAllSessions(target._id);
  await cutOffUser(target._id); // sessions are revoked: end their live connections as well
  // A locked-out employee should be able to sign in with the new password straight away.
  await clearLoginLocks(target);

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.PASSWORD_RESET,
    entity: 'User',
    entityId: target._id,
    metadata: { employeeId: target.employeeId },
  });
  const updated = await User.findById(target._id);
  return { user: updated, temporaryPassword: generated ? temporaryPassword : undefined };
}

/** Manager action: clears the account lock AND every IP lockout / login throttle for this account. */
export async function unlockUser(actor, id) {
  const target = await findTarget(id);
  await User.updateOne({ _id: target._id }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
  await clearLoginLocks(target);
  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.ACCOUNT_UNLOCKED,
    entity: 'User',
    entityId: target._id,
    metadata: { employeeId: target.employeeId },
  });
  return User.findById(target._id);
}
