// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import crypto from 'node:crypto';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import { AUDIT_ACTIONS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import {
  LOCK_MINUTES,
  MAX_ACCOUNT_FAILED_LOGINS,
  MAX_FAILED_LOGINS,
  REFRESH_REUSE_GRACE_MS,
  REFRESH_TTL_SECONDS,
} from '../lib/authConfig.js';
import { signAccessToken } from '../lib/jwt.js';
import { ApiError } from '../lib/http.js';
import { clearRateLimit, consumeRateLimit, limitedUntil } from '../lib/rateLimit.js';
import { dummyHash, hashPassword, verifyPassword } from '../lib/password.js';
import { recordAudit } from './auditService.js';

const INVALID_CREDENTIALS = 'Invalid employee ID/email or password';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function normalizeIdentifier(identifier) {
  const value = identifier.trim();
  return value.includes('@')
    ? { kind: 'email', value: value.toLowerCase() }
    : { kind: 'employeeId', value: value.toUpperCase() };
}

/** Creates a refresh token record (only its hash is stored). */
async function createRefreshToken(userId, familyId) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const doc = await RefreshToken.create({
    userId,
    familyId,
    tokenHash: sha256(raw),
    expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
  });
  return { raw, doc };
}

async function issueSession(user, familyId = crypto.randomUUID()) {
  const access = await signAccessToken({ sub: String(user._id), role: user.role });
  const { raw, doc } = await createRefreshToken(user._id, familyId);
  return { access, refresh: raw, refreshId: doc._id };
}

const revokeFamily = (familyId) =>
  RefreshToken.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });

/**
 * Lockout is keyed on account + IP, so a stranger typing wrong passwords for a known employee ID
 * only locks THEMSELVES out; the real employee (a different IP) can still sign in.
 * A much higher account-wide ceiling still stops a distributed (many-IP) guessing attack;
 * a manager clears either kind with "Unlock account".
 */
export const ipLockKey = (userId, ip) => `login:lock:${userId}:${ip}`;

async function registerFailedLogin(user, ip) {
  const attempt = await consumeRateLimit(ipLockKey(user._id, ip), {
    limit: MAX_FAILED_LOGINS,
    windowSeconds: LOCK_MINUTES * 60,
  });
  if (attempt.remaining === 0) {
    await recordAudit({
      actorId: user._id,
      action: AUDIT_ACTIONS.ACCOUNT_LOCKED,
      entity: 'User',
      entityId: user._id,
      metadata: { scope: 'ip', ip, lockMinutes: LOCK_MINUTES },
    });
  }

  const updated = await User.findByIdAndUpdate(
    user._id,
    { $inc: { failedLoginAttempts: 1 } },
    { returnDocument: 'after' },
  );
  if (updated && updated.failedLoginAttempts >= MAX_ACCOUNT_FAILED_LOGINS) {
    await User.updateOne(
      { _id: user._id },
      { $set: { lockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000), failedLoginAttempts: 0 } },
    );
    await recordAudit({
      actorId: user._id,
      action: AUDIT_ACTIONS.ACCOUNT_LOCKED,
      entity: 'User',
      entityId: user._id,
      metadata: { scope: 'account', lockMinutes: LOCK_MINUTES },
    });
  }
}

const lockedError = (minutes) =>
  new ApiError(
    423,
    `Account temporarily locked after too many failed attempts. Try again in ${minutes} minute(s), or ask your manager to unlock it.`,
    { headers: { 'Retry-After': String(minutes * 60) } },
  );

export async function login({ identifier, password }, { ip }) {
  await connectDB();
  const id = normalizeIdentifier(identifier);

  const byIp = await consumeRateLimit(`login:ip:${ip}`, { limit: 30, windowSeconds: 900 });
  // Per IP + identifier: someone else hammering your employee ID cannot use up YOUR attempts.
  const byId = await consumeRateLimit(`login:id:${id.value}:${ip}`, { limit: 10, windowSeconds: 900 });
  if (!byIp.allowed || !byId.allowed) {
    const retryAfter = Math.max(byIp.retryAfterSeconds, byId.retryAfterSeconds);
    throw new ApiError(429, 'Too many login attempts. Please try again later.', {
      headers: { 'Retry-After': String(retryAfter) },
    });
  }

  const user = await User.findOne({ [id.kind]: id.value }).select('+passwordHash');

  if (!user) {
    await verifyPassword(password, await dummyHash()); // equalise timing
    await recordAudit({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      entity: 'User',
      metadata: { identifier: id.value, reason: 'unknown_user', ip },
    });
    throw new ApiError(401, INVALID_CREDENTIALS);
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    throw lockedError(Math.ceil((user.lockUntil.getTime() - Date.now()) / 60_000));
  }
  const ipLockedUntil = await limitedUntil(ipLockKey(user._id, ip), MAX_FAILED_LOGINS);
  if (ipLockedUntil) {
    throw lockedError(Math.max(1, Math.ceil((ipLockedUntil.getTime() - Date.now()) / 60_000)));
  }

  const passwordOk = await verifyPassword(password, user.passwordHash);
  if (!passwordOk) {
    await registerFailedLogin(user, ip);
    await recordAudit({
      actorId: user._id,
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      entity: 'User',
      entityId: user._id,
      metadata: { reason: 'bad_password', ip },
    });
    throw new ApiError(401, INVALID_CREDENTIALS);
  }

  // Only someone who knows the password learns the account is deactivated.
  if (!user.isActive) {
    throw new ApiError(403, 'This account has been deactivated. Please contact your manager.');
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: new Date() } },
  );
  await clearRateLimit(`login:id:${id.value}:${ip}`);
  await clearRateLimit(ipLockKey(user._id, ip));

  const session = await issueSession(user);
  await recordAudit({
    actorId: user._id,
    action: AUDIT_ACTIONS.LOGIN,
    entity: 'User',
    entityId: user._id,
    metadata: { ip },
  });
  return { user, session };
}

/** Rotates the refresh token. Reuse of a rotated token revokes the whole family. */
export async function refresh(rawToken) {
  if (!rawToken) throw new ApiError(401, 'Not authenticated');
  await connectDB();

  const record = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!record) throw new ApiError(401, 'Session expired. Please sign in again.');

  if (record.revokedAt) {
    const rotated = Boolean(record.replacedBy);
    const outsideGrace = Date.now() - record.revokedAt.getTime() > REFRESH_REUSE_GRACE_MS;
    if (rotated && outsideGrace) {
      // A token that was already rotated is being replayed: assume theft.
      await revokeFamily(record.familyId);
      await recordAudit({
        actorId: record.userId,
        action: AUDIT_ACTIONS.TOKEN_REUSE_DETECTED,
        entity: 'User',
        entityId: record.userId,
      });
    }
    throw new ApiError(401, 'Session expired. Please sign in again.');
  }

  if (record.expiresAt <= new Date()) throw new ApiError(401, 'Session expired. Please sign in again.');

  const user = await User.findById(record.userId);
  if (!user || !user.isActive) {
    await revokeFamily(record.familyId);
    throw new ApiError(401, 'Session expired. Please sign in again.');
  }

  // Atomically claim the token; if another request already did, this one loses.
  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: record._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  if (!claimed) throw new ApiError(401, 'Session expired. Please sign in again.');

  const session = await issueSession(user, record.familyId);
  await RefreshToken.updateOne({ _id: record._id }, { $set: { replacedBy: session.refreshId } });
  return { user, session };
}

export async function logout(rawToken) {
  if (!rawToken) return;
  await connectDB();
  const record = await RefreshToken.findOne({ tokenHash: sha256(rawToken) });
  if (!record) return;
  await revokeFamily(record.familyId);
  await recordAudit({
    actorId: record.userId,
    action: AUDIT_ACTIONS.LOGOUT,
    entity: 'User',
    entityId: record.userId,
  });
}

export async function changePassword(user, { currentPassword, newPassword }) {
  await connectDB();

  const limit = await consumeRateLimit(`pwchange:${user._id}`, { limit: 10, windowSeconds: 3600 });
  if (!limit.allowed) {
    throw new ApiError(429, 'Too many attempts. Please try again later.', {
      headers: { 'Retry-After': String(limit.retryAfterSeconds) },
    });
  }

  const full = await User.findById(user._id).select('+passwordHash');
  if (!(await verifyPassword(currentPassword, full.passwordHash))) {
    // 400 (not 401) so the client does not mistake it for an expired session.
    throw new ApiError(400, 'Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw new ApiError(400, 'New password must be different from the current password');
  }

  const now = new Date();
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        passwordHash: await hashPassword(newPassword),
        mustChangePassword: false,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockUntil: null,
      },
    },
  );

  // Sign out every other device, then keep this one signed in with a fresh session.
  await RefreshToken.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: now } });
  const fresh = await User.findById(user._id);
  const session = await issueSession(fresh);

  await recordAudit({
    actorId: user._id,
    action: AUDIT_ACTIONS.PASSWORD_CHANGED,
    entity: 'User',
    entityId: user._id,
  });
  return { user: fresh, session };
}
