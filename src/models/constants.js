export const ROLES = Object.freeze({
  MANAGER: 'MANAGER',
  SUPERVISOR: 'SUPERVISOR',
  STAFF: 'STAFF',
});
export const ROLE_VALUES = Object.values(ROLES);

export const ROOM_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  ARCHIVED: 'ARCHIVED',
});
export const ROOM_STATUS_VALUES = Object.values(ROOM_STATUS);

export const CHECKLIST_STATUS = Object.freeze({
  PENDING: 'PENDING',
  DONE: 'DONE',
});
export const CHECKLIST_STATUS_VALUES = Object.values(CHECKLIST_STATUS);

export const MESSAGE_TYPE = Object.freeze({
  TEXT: 'TEXT',
  VOICE: 'VOICE',
  IMAGE: 'IMAGE',
});
export const MESSAGE_TYPE_VALUES = Object.values(MESSAGE_TYPE);

export const MESSAGE_MAX_LENGTH = 1000;
export const VOICE_MAX_SECONDS = 60;
// Images (photos only). The browser shrinks photos before upload; this is the server's hard cap
// (Vercel's request body limit is 4.5 MB, so stay under it).
export const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
// @mentions: at most this many people can be tagged in one message.
export const MAX_MENTIONS = 10;
// Replies keep a short copy of the quoted message so the quote still shows if the original is far up.
export const REPLY_PREVIEW_LENGTH = 120;
export const FLIGHT_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const FLIGHT_NUMBER_REGEX = /^[A-Z0-9]{2,8}$/; // e.g. SA849, 6E123
export const AIRPORT_CODE_REGEX = /^[A-Z]{3,4}$/; // IATA (3) or ICAO (4)
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Notification types (stored in notifications.type).
export const NOTIFICATION_TYPES = Object.freeze({
  ROOM_ASSIGNED: 'ROOM_ASSIGNED',
  ROOM_REMOVED: 'ROOM_REMOVED',
  ROOM_ARCHIVED: 'ROOM_ARCHIVED',
  MENTIONED: 'MENTIONED',
});

// Voice recordings of a deleted room are removed from Cloudinary this many days after the delete.
export const MEDIA_PURGE_AFTER_DAYS = 30;

export const MONITOR_DELAY = Object.freeze({ windowMinutes: 60, minProgressPct: 75 });

// Users who can be put into a flight room (managers run the rooms, they are not assigned to them).
export const ASSIGNABLE_ROLES = Object.freeze([ROLES.STAFF, ROLES.SUPERVISOR]);

// Audit action names used by services in later phases (kept here so they never drift).
export const AUDIT_ACTIONS = Object.freeze({
  LOGIN: 'LOGIN',
  LOGIN_FAILED: 'LOGIN_FAILED',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_UNLOCKED: 'ACCOUNT_UNLOCKED',
  TOKEN_REUSE_DETECTED: 'TOKEN_REUSE_DETECTED',
  LOGOUT: 'LOGOUT',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  USER_CREATED: 'USER_CREATED',
  USER_UPDATED: 'USER_UPDATED',
  USER_ACTIVATED: 'USER_ACTIVATED',
  USER_DEACTIVATED: 'USER_DEACTIVATED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  ROOM_CREATED: 'ROOM_CREATED',
  ROOM_UPDATED: 'ROOM_UPDATED',
  ROOM_ARCHIVED: 'ROOM_ARCHIVED',
  ROOM_DELETED: 'ROOM_DELETED',
  MEMBER_ASSIGNED: 'MEMBER_ASSIGNED',
  MEMBER_REMOVED: 'MEMBER_REMOVED',
  TEMPLATE_CREATED: 'TEMPLATE_CREATED',
  TEMPLATE_UPDATED: 'TEMPLATE_UPDATED',
  TEMPLATE_REORDERED: 'TEMPLATE_REORDERED',
  TEMPLATE_DISABLED: 'TEMPLATE_DISABLED',
  CHECKLIST_COMPLETED: 'CHECKLIST_COMPLETED',
  CHECKLIST_UNDONE: 'CHECKLIST_UNDONE',
  MEDIA_PURGED: 'MEDIA_PURGED',
});
