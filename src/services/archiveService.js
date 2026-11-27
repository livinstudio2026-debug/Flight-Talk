import FlightRoom from '../models/FlightRoom.js';
import RoomMember from '../models/RoomMember.js';
import RoomChecklistItem from '../models/RoomChecklistItem.js';
import Message from '../models/Message.js';
import AuditLog from '../models/AuditLog.js';
import User from '../models/User.js';
import {
  AUDIT_ACTIONS,
  CHECKLIST_STATUS,
  MESSAGE_TYPE,
  NOTIFICATION_TYPES,
  ROLES,
  ROOM_STATUS,
} from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { toArchiveListItem, toArchiveMember, toUndoRecord } from '../lib/dto.js';
import { recordAudit } from './auditService.js';
import { createNotification } from './notificationService.js';
import { listMessages } from './messageService.js';
import { emitRoomArchived, emitRoomDeleted } from './realtimeService.js';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WHO = 'name employeeId';

/** Archived rooms keep their full chat, checklist record and team; nothing is copied or moved. */
export const ARCHIVE_VIEW_MESSAGES = 50;

/**
 * Archives an ACTIVE room (`room` comes from requireRoomAccess, role gate = MANAGER).
 *
 * The status change is ONE atomic update that only matches an ACTIVE, non-deleted room, so two
 * managers clicking at once produce exactly one winner (the other gets 409). After the write:
 * audit, a notification for each assigned STAFF member, then the real-time event, after which the
 * staff's connections are cut so every staff subscription to the room is re-authorized and refused.
 * Supervisors keep read access to archives, so only STAFF are cut off.
 */
export async function archiveRoom(actor, room) {
  await connectDB();

  const archived = await FlightRoom.findOneAndUpdate(
    { _id: room._id, status: ROOM_STATUS.ACTIVE, deletedAt: null },
    { $set: { status: ROOM_STATUS.ARCHIVED, archivedAt: new Date(), archivedBy: actor._id } },
    { returnDocument: 'after' },
  );
  if (!archived) throw new ApiError(409, 'This room is already archived');

  const memberships = await RoomMember.find({ roomId: archived._id, removedAt: null })
    .select('userId')
    .populate('userId', 'role');
  const staffUserIds = memberships
    .filter((m) => m.userId?.role === ROLES.STAFF)
    .map((m) => String(m.userId._id));

  const [checklist] = await RoomChecklistItem.aggregate([
    { $match: { roomId: archived._id } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', CHECKLIST_STATUS.DONE] }, 1, 0] } },
      },
    },
  ]);
  const total = checklist?.total ?? 0;
  const done = checklist?.done ?? 0;

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.ROOM_ARCHIVED,
    entity: 'FlightRoom',
    entityId: archived._id,
    metadata: {
      flightNumber: archived.flightNumber,
      flightDate: archived.flightDate,
      checklistDone: done,
      checklistTotal: total,
      pendingAtArchive: total - done,
      staffNotified: staffUserIds.length,
    },
  });

  for (const userId of staffUserIds) {
    await createNotification(userId, NOTIFICATION_TYPES.ROOM_ARCHIVED, {
      roomId: String(archived._id),
      flightNumber: archived.flightNumber,
      flightDate: archived.flightDate,
      archivedBy: actor.name,
    });
  }
  await emitRoomArchived({ room: archived, staffUserIds });
  return { room: archived, checklist: { total, done, pending: total - done } };
}

// ---------------------------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------------------------

const countBy = (Model, ids, extraMatch = {}) =>
  Model.aggregate([
    { $match: { roomId: { $in: ids }, ...extraMatch } },
    { $group: { _id: '$roomId', count: { $sum: 1 } } },
  ]).then((rows) => new Map(rows.map((r) => [String(r._id), r.count])));

/** ARCHIVED, non-deleted rooms, newest archive first. Filters: search text, flight-date range. */
export async function listArchives({ search, from, to, page, limit }) {
  await connectDB();
  const filter = { status: ROOM_STATUS.ARCHIVED, deletedAt: null };
  if (from || to) {
    filter.flightDate = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ flightNumber: rx }, { origin: rx }, { destination: rx }];
  }

  const [total, rooms] = await Promise.all([
    FlightRoom.countDocuments(filter),
    FlightRoom.find(filter)
      .sort({ archivedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);

  const ids = rooms.map((r) => r._id);
  let checklists = new Map();
  let messages = new Map();
  let voices = new Map();
  let members = new Map();
  let archivers = new Map();

  if (ids.length > 0) {
    const [checklistRows, messageMap, voiceMap, memberMap, users] = await Promise.all([
      RoomChecklistItem.aggregate([
        { $match: { roomId: { $in: ids } } },
        {
          $group: {
            _id: '$roomId',
            total: { $sum: 1 },
            done: { $sum: { $cond: [{ $eq: ['$status', CHECKLIST_STATUS.DONE] }, 1, 0] } },
          },
        },
      ]),
      countBy(Message, ids),
      countBy(Message, ids, { type: MESSAGE_TYPE.VOICE }),
      countBy(RoomMember, ids), // everyone who was ever assigned
      User.find({ _id: { $in: [...new Set(rooms.map((r) => r.archivedBy).filter(Boolean).map(String))] } }).select(WHO),
    ]);
    checklists = new Map(checklistRows.map((r) => [String(r._id), { total: r.total, done: r.done }]));
    messages = messageMap;
    voices = voiceMap;
    members = memberMap;
    archivers = new Map(users.map((u) => [String(u._id), { id: String(u._id), name: u.name, employeeId: u.employeeId }]));
  }

  const items = rooms.map((room) =>
    toArchiveListItem({
      room,
      archivedBy: archivers.get(String(room.archivedBy)),
      checklist: checklists.get(String(room.id)) ?? { total: 0, done: 0 },
      messageCount: messages.get(String(room.id)) ?? 0,
      voiceCount: voices.get(String(room.id)) ?? 0,
      memberCount: members.get(String(room.id)) ?? 0,
    }),
  );
  return { items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

// ---------------------------------------------------------------------------------------------
// Detail (the read-only viewer)
// ---------------------------------------------------------------------------------------------

function assertArchived(room) {
  // An ACTIVE room is not an archive. Same 404 as "no such archive" so the two are not told apart.
  if (room.status !== ROOM_STATUS.ARCHIVED) throw new ApiError(404, 'Archive not found');
}

/**
 * Everything recorded about one archived turnaround: details, who archived it, the whole team
 * (including people removed during the shift), the checklist completion record (who + when for
 * every tick), manager corrections (undos with their reason) and the newest page of the chat.
 */
export async function getArchiveDetail(room) {
  assertArchived(room);
  await connectDB();

  const [members, items, archivedBy, messageCount, voiceCount, imageCount, page] = await Promise.all([
    RoomMember.find({ roomId: room._id })
      .sort({ assignedAt: 1, _id: 1 })
      .populate('userId', 'name employeeId role')
      .populate('assignedBy', 'name'),
    RoomChecklistItem.find({ roomId: room._id }).sort({ sortOrder: 1, _id: 1 }).populate('completedBy', WHO),
    User.findById(room.archivedBy).select(WHO),
    Message.countDocuments({ roomId: room._id }),
    Message.countDocuments({ roomId: room._id, type: MESSAGE_TYPE.VOICE }),
    Message.countDocuments({ roomId: room._id, type: MESSAGE_TYPE.IMAGE }),
    listMessages(room, { limit: ARCHIVE_VIEW_MESSAGES }),
  ]);

  const undoLogs = items.length
    ? await AuditLog.find({
        entity: 'RoomChecklistItem',
        entityId: { $in: items.map((i) => i._id) },
        action: AUDIT_ACTIONS.CHECKLIST_UNDONE,
      })
        .sort({ createdAt: 1 })
        .populate('actorId', WHO)
    : [];

  const done = items.filter((i) => i.status === CHECKLIST_STATUS.DONE).length;
  return {
    room,
    archivedBy,
    members: members.filter((m) => m.userId).map(toArchiveMember),
    items,
    summary: { total: items.length, done, pending: items.length - done },
    undos: undoLogs.map(toUndoRecord),
    counts: { messages: messageCount, voice: voiceCount, images: imageCount },
    messages: page.messages,
    hasMoreMessages: page.hasMore,
  };
}

/** Older chat pages for the viewer (`before` = oldest message id the viewer already shows). */
export async function listArchiveMessages(room, { before, limit }) {
  assertArchived(room);
  return listMessages(room, { before, limit });
}

// ---------------------------------------------------------------------------------------------
// Delete (soft)
// ---------------------------------------------------------------------------------------------

/**
 * Soft-deletes an ARCHIVED room: it disappears from every list and every API (requireRoomAccess
 * answers 404 for deleted rooms) but its rows stay for audit. Its voice recordings are removed
 * from Cloudinary by the purge cron MEDIA_PURGE_AFTER_DAYS later.
 *
 * Guards, in order: the typed flight number must match (400), the room must be ARCHIVED (409),
 * then ONE atomic update that only matches an ARCHIVED, not-yet-deleted room (a double click or a
 * second manager gets 409/404, never a second audit entry).
 */
export async function deleteArchive(actor, room, confirmFlightNumber) {
  if (confirmFlightNumber !== room.flightNumber) {
    throw new ApiError(400, 'Invalid input', {
      details: [{ field: 'confirmFlightNumber', message: `Type ${room.flightNumber} exactly to confirm` }],
    });
  }
  if (room.status !== ROOM_STATUS.ARCHIVED) {
    throw new ApiError(409, 'Only archived rooms can be deleted. Archive the room first.');
  }

  await connectDB();
  const deleted = await FlightRoom.findOneAndUpdate(
    { _id: room._id, status: ROOM_STATUS.ARCHIVED, deletedAt: null },
    { $set: { deletedAt: new Date(), deletedBy: actor._id } },
    { returnDocument: 'after' },
  );
  if (!deleted) throw new ApiError(404, 'Archive not found');

  const [messageCount, voiceCount] = await Promise.all([
    Message.countDocuments({ roomId: room._id }),
    Message.countDocuments({ roomId: room._id, type: MESSAGE_TYPE.VOICE }),
  ]);
  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.ROOM_DELETED,
    entity: 'FlightRoom',
    entityId: deleted._id,
    metadata: {
      flightNumber: deleted.flightNumber,
      flightDate: deleted.flightDate,
      messages: messageCount,
      voiceNotes: voiceCount,
      archivedAt: deleted.archivedAt,
    },
  });
  await emitRoomDeleted(deleted);
  return deleted;
}
