import mongoose from 'mongoose';
import RoomMember from '../models/RoomMember.js';
import User from '../models/User.js';
import { ASSIGNABLE_ROLES, AUDIT_ACTIONS, NOTIFICATION_TYPES } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import { emitMemberAdded, emitMemberRemoved } from './realtimeService.js';
import { createNotification } from './notificationService.js';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const OBJECT_ID = /^[a-f0-9]{24}$/i;

const summary = (user) => ({
  userId: String(user._id),
  name: user.name,
  employeeId: user.employeeId,
  role: user.role,
});

/** Current members of a room (removed ones are kept in the DB but not listed). */
export async function listMembers(room) {
  await connectDB();
  const rows = await RoomMember.find({ roomId: room._id, removedAt: null })
    .sort({ assignedAt: 1, _id: 1 })
    .populate('userId', 'name employeeId role department isActive')
    .populate('assignedBy', 'name');
  return rows
    .filter((row) => row.userId)
    .map((row) => ({
      userId: String(row.userId._id),
      name: row.userId.name,
      employeeId: row.userId.employeeId,
      role: row.userId.role,
      department: row.userId.department ?? '',
      isActive: row.userId.isActive,
      assignedAt: row.assignedAt,
      assignedBy: row.assignedBy?.name ?? null,
    }));
}

/** Active staff/supervisors who are not currently in the room. */
export async function listAssignable(room, { search, limit }) {
  await connectDB();
  const current = await RoomMember.find({ roomId: room._id, removedAt: null }).select('userId');
  const filter = {
    isActive: true,
    role: { $in: ASSIGNABLE_ROLES },
    _id: { $nin: current.map((m) => m.userId) },
  };
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { employeeId: rx }];
  }
  return User.find(filter).sort({ name: 1, _id: 1 }).limit(limit);
}

async function notifyAssigned(actor, room, user) {
  await createNotification(user._id, NOTIFICATION_TYPES.ROOM_ASSIGNED, {
    roomId: String(room._id),
    flightNumber: room.flightNumber,
    flightDate: room.flightDate,
    origin: room.origin,
    destination: room.destination,
    scheduledDeparture: room.scheduledDeparture,
    assignedBy: actor.name,
  });
}

/**
 * Assigns one or many users to an ACTIVE room (`room` comes from requireRoomAccess).
 * All-or-nothing validation first: if any id is unknown, deactivated or not STAFF/SUPERVISOR,
 * nobody is assigned. Then, per user:
 *   - never assigned        -> new row
 *   - previously removed    -> the SAME row is revived (unique (roomId, userId) index)
 *   - already assigned      -> skipped (no duplicate notification or audit)
 */
export async function assignMembers(actor, room, userIds) {
  await connectDB();
  const unique = [...new Set(userIds.map((id) => id.toLowerCase()))];

  const users = await User.find({ _id: { $in: unique } });
  const byId = new Map(users.map((u) => [String(u._id), u]));

  const problems = [];
  for (const id of unique) {
    const user = byId.get(id);
    if (!user) {
      problems.push({ field: 'userIds', message: `User ${id} was not found` });
    } else if (!user.isActive) {
      problems.push({
        field: 'userIds',
        message: `${user.name} (${user.employeeId}) is deactivated and cannot be assigned`,
      });
    } else if (!ASSIGNABLE_ROLES.includes(user.role)) {
      problems.push({
        field: 'userIds',
        message: `${user.name} (${user.employeeId}) is a ${user.role.toLowerCase()}; only staff and supervisors can be assigned`,
      });
    }
  }
  if (problems.length > 0) throw new ApiError(400, 'Some users cannot be assigned', { details: problems });

  const assigned = [];
  const alreadyAssigned = [];

  for (const id of unique) {
    const user = byId.get(id);
    const now = new Date();

    const revived = await RoomMember.findOneAndUpdate(
      { roomId: room._id, userId: user._id, removedAt: { $ne: null } },
      { $set: { removedAt: null, assignedAt: now, assignedBy: actor._id } },
    );
    if (revived) {
      assigned.push({ user, reassigned: true });
      continue;
    }

    try {
      await RoomMember.create({
        roomId: room._id,
        userId: user._id,
        assignedBy: actor._id,
        assignedAt: now,
      });
      assigned.push({ user, reassigned: false });
    } catch (error) {
      if (error?.code === 11000) alreadyAssigned.push(user); // already an active member
      else throw error;
    }
  }

  for (const { user, reassigned } of assigned) {
    await notifyAssigned(actor, room, user);
    await recordAudit({
      actorId: actor._id,
      action: AUDIT_ACTIONS.MEMBER_ASSIGNED,
      entity: 'FlightRoom',
      entityId: room._id,
      metadata: {
        userId: String(user._id),
        employeeId: user.employeeId,
        flightNumber: room.flightNumber,
        flightDate: room.flightDate,
        reassigned,
      },
    });
    await emitMemberAdded({ room, user, reassigned });
  }

  return { assigned: assigned.map((a) => summary(a.user)), alreadyAssigned: alreadyAssigned.map(summary) };
}

/** Soft-removes a member (keeps the row and its history). Effective on the very next request. */
export async function removeMember(actor, room, userId) {
  await connectDB();
  if (typeof userId !== 'string' || !OBJECT_ID.test(userId) || !mongoose.isValidObjectId(userId)) {
    throw new ApiError(404, 'That user is not assigned to this room');
  }

  const removed = await RoomMember.findOneAndUpdate(
    { roomId: room._id, userId, removedAt: null },
    { $set: { removedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!removed) throw new ApiError(404, 'That user is not assigned to this room');

  const user = await User.findById(userId).select('name employeeId role');
  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.MEMBER_REMOVED,
    entity: 'FlightRoom',
    entityId: room._id,
    metadata: {
      userId,
      employeeId: user?.employeeId,
      flightNumber: room.flightNumber,
      flightDate: room.flightDate,
    },
  });
  await createNotification(userId, NOTIFICATION_TYPES.ROOM_REMOVED, {
    roomId: String(room._id),
    flightNumber: room.flightNumber,
    flightDate: room.flightDate,
    removedBy: actor.name,
  });
  await emitMemberRemoved({ room, userId });
  return user ? summary(user) : { userId, name: null, employeeId: null, role: null };
}
