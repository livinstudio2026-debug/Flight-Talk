// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import RoomChecklistItem from '../models/RoomChecklistItem.js';
import { AUDIT_ACTIONS, CHECKLIST_STATUS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';
import { emitChecklistUpdated } from './realtimeService.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const notFound = () => new ApiError(404, 'Checklist item not found');
const WHO = 'name employeeId';

/** Items of a room in checklist order, with who completed each, plus a summary. */
export async function listChecklist(room) {
  await connectDB();
  const items = await RoomChecklistItem.find({ roomId: room._id })
    .sort({ sortOrder: 1, _id: 1 })
    .populate('completedBy', WHO);
  const done = items.filter((i) => i.status === CHECKLIST_STATUS.DONE).length;
  return { items, summary: { total: items.length, done, pending: items.length - done } };
}

async function loadItem(room, itemId) {
  if (typeof itemId !== 'string' || !OBJECT_ID.test(itemId)) throw notFound();
  const item = await RoomChecklistItem.findOne({ _id: itemId, roomId: room._id }).populate(
    'completedBy',
    WHO,
  );
  if (!item) throw notFound();
  return item;
}

/**
 * Ticks an item. `room` comes from requireRoomAccess (already access-checked, ACTIVE).
 *
 * The write is a single atomic update that only matches a PENDING item, so when several people
 * tap at the same moment exactly one wins; everybody else gets the winner's record back with
 * `changed: false`. Only the winner is audited.
 */
export async function completeItem(actor, room, itemId) {
  await connectDB();
  if (typeof itemId !== 'string' || !OBJECT_ID.test(itemId)) throw notFound();

  const won = await RoomChecklistItem.findOneAndUpdate(
    { _id: itemId, roomId: room._id, status: CHECKLIST_STATUS.PENDING },
    { $set: { status: CHECKLIST_STATUS.DONE, completedBy: actor._id, completedAt: new Date() } },
    { returnDocument: 'after' },
  ).populate('completedBy', WHO);

  if (!won) {
    // Not pending any more (or not in this room): report the current state.
    return { item: await loadItem(room, itemId), changed: false };
  }

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.CHECKLIST_COMPLETED,
    entity: 'RoomChecklistItem',
    entityId: won._id,
    metadata: {
      roomId: String(room._id),
      flightNumber: room.flightNumber,
      flightDate: room.flightDate,
      label: won.label,
    },
  });
  // Only the winner publishes, so a burst of simultaneous taps produces ONE live event.
  await emitChecklistUpdated({ actor, room, item: won, kind: 'completed' });
  return { item: won, changed: true };
}

/**
 * Manager-only undo: DONE -> PENDING, completion fields cleared, reason and the previous
 * completion recorded in the audit log.
 */
export async function undoItem(actor, room, itemId, reason) {
  await connectDB();
  if (typeof itemId !== 'string' || !OBJECT_ID.test(itemId)) throw notFound();

  const before = await RoomChecklistItem.findOneAndUpdate(
    { _id: itemId, roomId: room._id, status: CHECKLIST_STATUS.DONE },
    { $set: { status: CHECKLIST_STATUS.PENDING, completedBy: null, completedAt: null } },
    { returnDocument: 'before' },
  ).populate('completedBy', WHO);

  if (!before) {
    await loadItem(room, itemId); // 404 if the item does not exist in this room
    throw new ApiError(409, 'This item is not completed, so there is nothing to undo');
  }

  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.CHECKLIST_UNDONE,
    entity: 'RoomChecklistItem',
    entityId: before._id,
    metadata: {
      roomId: String(room._id),
      flightNumber: room.flightNumber,
      flightDate: room.flightDate,
      label: before.label,
      reason,
      previouslyCompletedBy: before.completedBy
        ? { id: String(before.completedBy._id), employeeId: before.completedBy.employeeId }
        : null,
      previouslyCompletedAt: before.completedAt,
    },
  });
  const fresh = await loadItem(room, itemId);
  await emitChecklistUpdated({ actor, room, item: fresh, kind: 'undone' });
  return fresh;
}
