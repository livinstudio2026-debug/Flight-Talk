import RoomChecklistItem from '../models/RoomChecklistItem.js';
import RoomMember from '../models/RoomMember.js';
import { CHECKLIST_STATUS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { toChecklistItem, toMessage, toNotification, toPublicRoom } from '../lib/dto.js';
import { EVENTS, MONITOR_CHANNEL, roomChannel, userChannel } from '../lib/pusher/channels.js';
import { publish, terminateUserConnections } from '../lib/pusher/server.js';

/**
 * Real-time events (Phase 10). Business services call these AFTER their database write succeeded.
 * Nothing here ever throws: a failed event is logged and the request carries on (the browser
 * also refetches whenever it reconnects, so a lost event heals itself).
 *
 * We await every publish on purpose: on serverless the function can be frozen the moment the
 * response is sent, which would silently drop a fire-and-forget request.
 */
async function safely(label, fn) {
  try {
    await fn();
  } catch (error) {
    console.error(`[realtime] ${label} failed:`, error.message);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const roomRef = (room) => ({ roomId: String(room._id), flightNumber: room.flightNumber });
const memberOf = (user) => ({
  userId: String(user._id),
  name: user.name,
  employeeId: user.employeeId,
  role: user.role,
});

async function checklistSummary(roomId) {
  await connectDB();
  const [row] = await RoomChecklistItem.aggregate([
    { $match: { roomId } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', CHECKLIST_STATUS.DONE] }, 1, 0] } },
      },
    },
  ]);
  const total = row?.total ?? 0;
  const done = row?.done ?? 0;
  return { total, done, pending: total - done };
}

/**
 * An item was ticked (`kind: 'completed'`) or reset by a manager (`kind: 'undone'`).
 * `item` must have `completedBy` populated. Carries the whole item so clients render it directly.
 */
export const emitChecklistUpdated = ({ actor, room, item, kind }) =>
  safely(EVENTS.CHECKLIST_UPDATED, async () => {
    const summary = await checklistSummary(room._id);
    await publish([roomChannel(room._id), MONITOR_CHANNEL], EVENTS.CHECKLIST_UPDATED, {
      ...roomRef(room),
      kind,
      item: toChecklistItem(item),
      summary,
      actor: { id: String(actor._id), name: actor.name },
      at: new Date().toISOString(),
    });
  });

/**
 * A message was saved. Delivered on the room channel (the open chat), the monitor channel
 * (managers/supervisors watching everything) and each assigned member's own channel (their room
 * list shows an unread badge even while another room is open). The sender is left out of the last
 * group: their screen already has the message. A client subscribed to two of these channels hears
 * it twice and ignores the repeat by message id.
 * `message.senderId` must be populated.
 */
export const emitMessageNew = ({ actor, room, message }) =>
  safely(EVENTS.MESSAGE_NEW, async () => {
    await connectDB();
    const members = await RoomMember.find({ roomId: room._id, removedAt: null }).select('userId');
    const memberChannels = members
      .map((m) => String(m.userId))
      .filter((id) => id !== String(actor._id))
      .slice(0, 90) // Pusher allows 100 channels per trigger
      .map(userChannel);
    await publish([roomChannel(room._id), MONITOR_CHANNEL, ...memberChannels], EVENTS.MESSAGE_NEW, {
      ...roomRef(room),
      message: toMessage(message),
    });
  });

/** A new room exists: managers and supervisors watching the monitor channel see it appear. */
export const emitRoomCreated = (room) =>
  safely(EVENTS.ROOM_CREATED, () =>
    publish(MONITOR_CHANNEL, EVENTS.ROOM_CREATED, { room: toPublicRoom(room) }),
  );

/** Flight details were edited. */
export const emitRoomUpdated = (room) =>
  safely(EVENTS.ROOM_UPDATED, () =>
    publish([roomChannel(room._id), MONITOR_CHANNEL], EVENTS.ROOM_UPDATED, {
      room: toPublicRoom(room),
    }),
  );

/** Someone was assigned. The new member hears about it on their own user channel. */
export const emitMemberAdded = ({ room, user, reassigned = false }) =>
  safely(EVENTS.MEMBER_ADDED, () =>
    publish(
      [roomChannel(room._id), userChannel(user._id), MONITOR_CHANNEL],
      EVENTS.MEMBER_ADDED,
      {
        ...roomRef(room),
        flightDate: room.flightDate,
        member: memberOf(user),
        reassigned,
      },
    ),
  );

/**
 * Someone was removed. Publish first so they (and everyone else) hear why, then cut their
 * connections: on reconnect every subscription is authorized again and the room is now refused.
 */
export const emitMemberRemoved = ({ room, userId }) =>
  safely(EVENTS.MEMBER_REMOVED, async () => {
    await publish(
      [roomChannel(room._id), userChannel(userId), MONITOR_CHANNEL],
      EVENTS.MEMBER_REMOVED,
      { ...roomRef(room), userId: String(userId) },
    );
    // The event and the termination travel on separate Pusher requests; give the event a moment to
    // reach the person first so they see "you were removed" instead of a silent disconnect.
    await sleep(250);
    await terminateUserConnections(userId);
  });

/**
 * A room was archived (archiveService passes the ids of the assigned STAFF): they hear about it, then their connections are cut so they lose the room.
 */
export const emitRoomArchived = ({ room, staffUserIds = [] }) =>
  safely(EVENTS.ROOM_ARCHIVED, async () => {
    await publish(
      [roomChannel(room._id), MONITOR_CHANNEL, ...staffUserIds.map(userChannel)],
      EVENTS.ROOM_ARCHIVED,
      { ...roomRef(room) },
    );
    await sleep(250);
    for (const id of staffUserIds) await terminateUserConnections(id);
  });

/** An archived room was deleted: the monitor channel (archive lists) drops it. */
export const emitRoomDeleted = (room) =>
  safely(EVENTS.ROOM_DELETED, () =>
    publish(MONITOR_CHANNEL, EVENTS.ROOM_DELETED, { ...roomRef(room) }),
  );

/**
 * Deactivation, password reset or a role change: whatever this user is currently connected to
 * must be re-authorized, so close their connections.
 */
export const cutOffUser = (userId) =>
  safely('terminate user connections', () => terminateUserConnections(userId));

export const emitNotificationNew = (notification) =>
  safely(EVENTS.NOTIFICATION_NEW, () =>
    publish(userChannel(notification.userId), EVENTS.NOTIFICATION_NEW, {
      notification: toNotification(notification),
    }),
  );
