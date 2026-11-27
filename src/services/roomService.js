import mongoose from 'mongoose';
import FlightRoom from '../models/FlightRoom.js';
import RoomMember from '../models/RoomMember.js';
import RoomChecklistItem from '../models/RoomChecklistItem.js';
import ChecklistTemplate from '../models/ChecklistTemplate.js';
import { AUDIT_ACTIONS, CHECKLIST_STATUS, ROLES, ROOM_STATUS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import { emitRoomCreated, emitRoomUpdated } from './realtimeService.js';
import { unreadCounts } from './messageService.js';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function rethrowDuplicate(error, { flightNumber, flightDate }) {
  if (error?.code === 11000) {
    throw new ApiError(
      409,
      `A flight room for ${flightNumber} on ${flightDate} already exists. Each flight and date can only have one room.`,
    );
  }
  throw error;
}

/**
 * Creates a room and snapshots the active checklist template into it, atomically:
 * either the room AND all its checklist items exist, or neither does.
 */
export async function createRoom(actor, input) {
  await connectDB();
  const session = await mongoose.startSession();
  let room;
  let itemCount = 0;

  try {
    await session.withTransaction(async () => {
      [room] = await FlightRoom.create(
        [
          {
            flightNumber: input.flightNumber,
            flightDate: input.flightDate,
            origin: input.origin,
            destination: input.destination,
            scheduledDeparture: input.scheduledDeparture,
            status: ROOM_STATUS.ACTIVE,
            createdBy: actor._id,
          },
        ],
        { session },
      );

      const templates = await ChecklistTemplate.find({ isActive: true })
        .sort({ sortOrder: 1, _id: 1 })
        .session(session);
      itemCount = templates.length;
      if (itemCount > 0) {
        await RoomChecklistItem.insertMany(
          templates.map((t) => ({
            roomId: room._id,
            label: t.label,
            sortOrder: t.sortOrder,
            status: CHECKLIST_STATUS.PENDING,
          })),
          { session },
        );
      }
    });
  } catch (error) {
    rethrowDuplicate(error, input);
  } finally {
    await session.endSession();
  }

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.ROOM_CREATED,
    entity: 'FlightRoom',
    entityId: room._id,
    metadata: {
      flightNumber: room.flightNumber,
      flightDate: room.flightDate,
      checklistItems: itemCount,
    },
  });
  await emitRoomCreated(room);
  return { room, checklistItems: itemCount };
}

/** { [roomId]: { total, done } } for the given rooms, in one aggregation (no N+1). */
async function checklistCounts(roomIds) {
  if (roomIds.length === 0) return new Map();
  const rows = await RoomChecklistItem.aggregate([
    { $match: { roomId: { $in: roomIds } } },
    {
      $group: {
        _id: '$roomId',
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', CHECKLIST_STATUS.DONE] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), { total: r.total, done: r.done }]));
}

async function memberCounts(roomIds) {
  if (roomIds.length === 0) return new Map();
  const rows = await RoomMember.aggregate([
    { $match: { roomId: { $in: roomIds }, removedAt: null } },
    { $group: { _id: '$roomId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

/**
 * Managers/supervisors: every non-deleted room. Staff: only ACTIVE rooms they are
 * currently assigned to (an ARCHIVED filter therefore returns nothing for staff).
 */
export async function listRooms(user, { status, date, search, page, limit }) {
  await connectDB();
  const filter = { deletedAt: null };

  if (user.role === ROLES.STAFF) {
    const memberships = await RoomMember.find({ userId: user._id, removedAt: null }).select(
      'roomId',
    );
    filter._id = { $in: memberships.map((m) => m.roomId) };
    filter.status = ROOM_STATUS.ACTIVE;
    if (status && status !== ROOM_STATUS.ACTIVE) filter._id = { $in: [] };
  } else if (status) {
    filter.status = status;
  }
  if (date) filter.flightDate = date;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ flightNumber: rx }, { origin: rx }, { destination: rx }];
  }

  const [total, rooms] = await Promise.all([
    FlightRoom.countDocuments(filter),
    FlightRoom.find(filter)
      .sort({ flightDate: -1, scheduledDeparture: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);

  const ids = rooms.map((r) => r._id);
  const [checklists, members, unread] = await Promise.all([
    checklistCounts(ids),
    memberCounts(ids),
    unreadCounts(user._id, ids),
  ]);
  const items = rooms.map((room) => ({
    room,
    checklist: checklists.get(String(room._id)) ?? { total: 0, done: 0 },
    memberCount: members.get(String(room._id)) ?? 0,
    unread: unread.get(String(room._id)) ?? 0,
  }));
  return { items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Room detail: current members and a checklist summary. */
export async function getRoomDetail(room) {
  await connectDB();
  const [members, counts] = await Promise.all([
    RoomMember.find({ roomId: room._id, removedAt: null })
      .sort({ assignedAt: 1 })
      .populate('userId', 'name employeeId role department isActive'),
    checklistCounts([room._id]),
  ]);
  const { total, done } = counts.get(String(room._id)) ?? { total: 0, done: 0 };
  return {
    members: members
      .filter((m) => m.userId)
      .map((m) => ({
        userId: String(m.userId._id),
        name: m.userId.name,
        employeeId: m.userId.employeeId,
        role: m.userId.role,
        assignedAt: m.assignedAt,
      })),
    checklist: { total, done, pending: total - done },
  };
}

/** Edits an ACTIVE room. `room` comes from requireRoomAccess (already access-checked). */
export async function updateRoom(actor, room, patch) {
  const changes = {};
  for (const key of ['flightNumber', 'flightDate', 'origin', 'destination', 'scheduledDeparture']) {
    if (patch[key] === undefined) continue;
    const before = room[key];
    const same =
      key === 'scheduledDeparture'
        ? before.getTime() === patch[key].getTime()
        : before === patch[key];
    if (!same) changes[key] = { from: before, to: patch[key] };
  }
  if (Object.keys(changes).length === 0) return room;

  const next = {
    flightNumber: patch.flightNumber ?? room.flightNumber,
    flightDate: patch.flightDate ?? room.flightDate,
    origin: patch.origin ?? room.origin,
    destination: patch.destination ?? room.destination,
  };
  if (next.origin && next.destination && next.origin === next.destination) {
    throw new ApiError(400, 'Invalid input', {
      details: [{ field: 'destination', message: 'Origin and destination must be different' }],
    });
  }

  const $set = Object.fromEntries(Object.entries(changes).map(([key, { to }]) => [key, to]));
  let updated;
  try {
    // Filter on status so a room archived a moment ago cannot be edited.
    updated = await FlightRoom.findOneAndUpdate(
      { _id: room._id, status: ROOM_STATUS.ACTIVE, deletedAt: null },
      { $set },
      { returnDocument: 'after', runValidators: true },
    );
  } catch (error) {
    rethrowDuplicate(error, next);
  }
  if (!updated) throw new ApiError(409, 'This room is archived and read-only');

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.ROOM_UPDATED,
    entity: 'FlightRoom',
    entityId: room._id,
    metadata: { changes },
  });
  await emitRoomUpdated(updated);
  return updated;
}
