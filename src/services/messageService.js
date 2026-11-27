// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import Message from '../models/Message.js';
import RoomMember from '../models/RoomMember.js';
import RoomRead from '../models/RoomRead.js';
import { MAX_MENTIONS, MESSAGE_TYPE, NOTIFICATION_TYPES } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { consumeRateLimit } from '../lib/rateLimit.js';
import { resolveMentions } from '../lib/mentions.js';
import { resolveReply } from './replyService.js';
import { createNotification } from './notificationService.js';
import { emitMessageNew } from './realtimeService.js';

const WHO = 'name employeeId role';

// Per person, per room. Generous for a busy turnaround, tight enough to stop a runaway client
// from burning the Pusher message quota.
export const MESSAGE_RATE = Object.freeze({ limit: 30, windowSeconds: 60 });

/**
 * One page of messages, always returned OLDEST FIRST (ready to render top to bottom).
 *   no cursor  -> the newest `limit` messages
 *   before=id  -> the `limit` messages just older than id (scrolling up)
 *   after=id   -> up to `limit` messages newer than id, oldest first (catch-up after a reconnect)
 * `hasMore` says whether more exist in the direction you are paging.
 */
export async function listMessages(room, { before, after, limit }) {
  await connectDB();
  const filter = { roomId: room._id };

  if (after) {
    filter._id = { $gt: after };
    const docs = await Message.find(filter)
      .sort({ _id: 1 })
      .limit(limit + 1)
      .populate('senderId', WHO);
    const hasMore = docs.length > limit;
    if (hasMore) docs.pop();
    return { messages: docs, hasMore };
  }

  if (before) filter._id = { $lt: before };
  const docs = await Message.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .populate('senderId', WHO);
  const hasMore = docs.length > limit;
  if (hasMore) docs.pop();
  return { messages: docs.reverse(), hasMore };
}

const findByClientId = (room, actor, clientId) =>
  Message.findOne({ roomId: room._id, senderId: actor._id, clientId }).populate('senderId', WHO);

/**
 * Who can be tagged in this room: its current members whose account is active.
 * (Managers are not assigned to rooms, so they are not taggable.)
 */
export async function taggableMembers(room) {
  await connectDB();
  const rows = await RoomMember.find({ roomId: room._id, removedAt: null })
    .select('userId')
    .populate('userId', 'name isActive');
  return rows
    .filter((r) => r.userId && r.userId.isActive)
    .map((r) => ({ userId: String(r.userId._id), name: r.userId.name }));
}

/** Tells each tagged person (bell + live). Never throws: the message is already saved. */
async function notifyMentioned({ actor, room, message, mentions }) {
  await Promise.all(
    mentions.map((m) =>
      createNotification(m.userId, NOTIFICATION_TYPES.MENTIONED, {
        roomId: String(room._id),
        flightNumber: room.flightNumber,
        flightDate: room.flightDate,
        mentionedBy: actor.name,
        messageId: String(message._id),
      }),
    ),
  );
}

/**
 * Saves a TEXT message, THEN tells the room. `room` comes from requireRoomAccess({ write: true }),
 * so access and the ACTIVE check already happened. `input` is already validated and sanitised.
 *
 * Idempotent per (room, sender, clientId): a retry returns the saved message with created:false
 * and publishes nothing, so a flaky connection never produces duplicates.
 */
export async function sendTextMessage(actor, room, { body, clientId, replyTo: replyToId, mentions: requestedMentions = [] }) {
  await connectDB();

  if (clientId) {
    const existing = await findByClientId(room, actor, clientId);
    if (existing) return { message: existing, created: false };
  }

  const replyTo = await resolveReply(room, replyToId);

  const limit = await consumeRateLimit(`msg:${actor._id}:${room._id}`, MESSAGE_RATE);
  if (!limit.allowed) {
    throw new ApiError(429, 'You are sending messages too fast. Wait a moment and try again.', {
      headers: { 'Retry-After': String(limit.retryAfterSeconds) },
    });
  }

  // Keep only tags that are real: the person is a current member AND "@their name" is in the text.
  const mentions = requestedMentions.length
    ? resolveMentions({
        body,
        requested: requestedMentions,
        members: await taggableMembers(room),
        selfId: actor._id,
        max: MAX_MENTIONS,
      })
    : [];

  let message;
  try {
    message = await Message.create({
      roomId: room._id,
      senderId: actor._id,
      type: MESSAGE_TYPE.TEXT,
      body,
      mentions,
      ...(replyTo ? { replyTo } : {}),
      ...(clientId ? { clientId } : {}),
    });
  } catch (error) {
    // Two copies of the same retry raced each other: the first one won, hand back its message.
    if (error?.code === 11000 && clientId) {
      const existing = await findByClientId(room, actor, clientId);
      if (existing) return { message: existing, created: false };
    }
    throw error;
  }

  await message.populate('senderId', WHO);
  await emitMessageNew({ actor, room, message });
  if (mentions.length) await notifyMentioned({ actor, room, message, mentions });
  return { message, created: true };
}

/**
 * Unread messages per room for one user: messages from other people newer than the user's read
 * pointer (`roomReads.lastReadMessageId`). Rooms never opened count everything.
 * Returns Map<roomId string, number>; rooms with nothing unread are absent.
 */
export async function unreadCounts(userId, roomIds) {
  if (!roomIds.length) return new Map();
  await connectDB();

  const reads = await RoomRead.find({ userId, roomId: { $in: roomIds } }).select(
    'roomId lastReadMessageId',
  );
  const lastRead = new Map(reads.map((r) => [String(r.roomId), r.lastReadMessageId]));

  const rows = await Message.aggregate([
    {
      $match: {
        $or: roomIds.map((roomId) => {
          const last = lastRead.get(String(roomId));
          return { roomId, senderId: { $ne: userId }, ...(last ? { _id: { $gt: last } } : {}) };
        }),
      },
    },
    { $group: { _id: '$roomId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.count]));
}

/**
 * Moves the user's read pointer forward (never backward; two tabs cannot undo each other).
 * Without `lastMessageId` it means "everything up to the newest message".
 */
export async function markRead(actor, room, lastMessageId) {
  await connectDB();

  let target = lastMessageId;
  if (target) {
    if (!(await Message.exists({ _id: target, roomId: room._id }))) {
      throw new ApiError(404, 'Message not found');
    }
  } else {
    target = (await Message.findOne({ roomId: room._id }).sort({ _id: -1 }).select('_id'))?._id;
  }

  if (target) {
    const write = () =>
      RoomRead.updateOne(
        { roomId: room._id, userId: actor._id },
        { $max: { lastReadMessageId: target } }, // $max = only ever moves forward
        { upsert: true },
      );
    try {
      await write();
    } catch (error) {
      if (error?.code !== 11000) throw error;
      await write(); // two first-time requests raced to create the row: the second one just updates
    }
  }

  const counts = await unreadCounts(actor._id, [room._id]);
  return { unread: counts.get(String(room._id)) ?? 0 };
}
