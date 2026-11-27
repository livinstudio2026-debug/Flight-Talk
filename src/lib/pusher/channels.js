/**
 * Channel and event names, shared by the server (publish / authorize) and the browser (subscribe).
 * Dependency-free on purpose: nothing here may import server-only code.
 *
 * Every channel is PRIVATE, so Pusher asks our /api/pusher/auth endpoint before any subscription.
 *
 *   private-room-{roomId}   members of the room, plus managers and supervisors
 *   private-monitor         managers and supervisors only
 *   private-user-{userId}   that one user only
 */
const OBJECT_ID = '[a-f0-9]{24}';
const ROOM_RE = new RegExp(`^private-room-(${OBJECT_ID})$`, 'i');
const USER_RE = new RegExp(`^private-user-(${OBJECT_ID})$`, 'i');

export const MONITOR_CHANNEL = 'private-monitor';
export const roomChannel = (roomId) => `private-room-${roomId}`;
export const userChannel = (userId) => `private-user-${userId}`;

export const CHANNEL_TYPES = Object.freeze({ ROOM: 'room', MONITOR: 'monitor', USER: 'user' });

/** 'private-room-<id>' -> { type: 'room', id }. Anything unrecognised -> null (and is denied). */
export function parseChannel(name) {
  if (typeof name !== 'string') return null;
  if (name === MONITOR_CHANNEL) return { type: CHANNEL_TYPES.MONITOR, id: null };
  const room = ROOM_RE.exec(name);
  if (room) return { type: CHANNEL_TYPES.ROOM, id: room[1].toLowerCase() };
  const user = USER_RE.exec(name);
  if (user) return { type: CHANNEL_TYPES.USER, id: user[1].toLowerCase() };
  return null;
}

// Events are only ever triggered by the server, after the database write succeeded.
export const EVENTS = Object.freeze({
  CHECKLIST_UPDATED: 'checklist:updated',
  MESSAGE_NEW: 'message:new',
  MEMBER_ADDED: 'member:added',
  MEMBER_REMOVED: 'member:removed',
  ROOM_CREATED: 'room:created',
  ROOM_UPDATED: 'room:updated',
  ROOM_ARCHIVED: 'room:archived',
  ROOM_DELETED: 'room:deleted',
  NOTIFICATION_NEW: 'notification:new',
});
