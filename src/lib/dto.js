/** Shapes sent to the browser (keep internal fields out). */
export function toPublicRoom(room) {
  return {
    id: String(room._id),
    flightNumber: room.flightNumber,
    flightDate: room.flightDate,
    origin: room.origin,
    destination: room.destination,
    scheduledDeparture: room.scheduledDeparture,
    status: room.status,
    archivedAt: room.archivedAt,
    createdAt: room.createdAt,
  };
}

/** Row in the room list: the room plus checklist progress and head-count. */
export function toRoomListItem({ room, checklist, memberCount, unread = 0 }) {
  return { ...toPublicRoom(room), checklist, memberCount, unread };
}

/** Manager-facing user shape (staff management). Never includes the password hash. */
export function toManagedUser(user) {
  return {
    id: String(user._id),
    employeeId: user.employeeId,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department ?? '',
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
    isLocked: Boolean(user.isIpLocked || (user.lockUntil && user.lockUntil > new Date())),
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
  };
}

/** A current member of a room (allocation page, room detail). No email, no hashes. */
export function toRoomMember(member) {
  return {
    userId: member.userId,
    name: member.name,
    employeeId: member.employeeId,
    role: member.role,
    department: member.department ?? '',
    isActive: member.isActive,
    assignedAt: member.assignedAt,
    assignedBy: member.assignedBy ?? null,
  };
}

/** A user who can still be assigned to a room. */
export function toAssignableUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    employeeId: user.employeeId,
    role: user.role,
    department: user.department ?? '',
  };
}

/** Checklist template item (manager's Checklist page). */
export function toTemplate(template) {
  return {
    id: String(template._id),
    label: template.label,
    description: template.description ?? '',
    sortOrder: template.sortOrder,
    isActive: Boolean(template.isActive),
    updatedAt: template.updatedAt,
  };
}

/** Checklist item inside a room. `completedBy` must be populated (name, employeeId). */
export function toChecklistItem(item) {
  const by = item.completedBy;
  return {
    id: String(item._id),
    label: item.label,
    sortOrder: item.sortOrder,
    status: item.status,
    completedBy: by ? { id: String(by._id), name: by.name, employeeId: by.employeeId } : null,
    completedAt: item.completedAt ?? null,
    // Lets the browser ignore a live event that arrives older than what it already shows.
    updatedAt: item.updatedAt ?? null,
  };
}

/**
 * A chat message. `senderId` must be populated (name, employeeId, role) so every message shows who
 * wrote it. Voice messages (Phase 12) add their fields here; the browser switches on `type`.
 */
export function toMessage(message) {
  const sender = message.senderId;
  const populated = sender && typeof sender === 'object' && sender.name !== undefined;
  return {
    id: String(message._id),
    roomId: String(message.roomId),
    type: message.type,
    body: message.body ?? '',
    audioDuration: message.type === 'VOICE' ? (message.audioDuration ?? null) : null,
    imageWidth: message.type === 'IMAGE' ? (message.imageWidth ?? null) : null,
    imageHeight: message.type === 'IMAGE' ? (message.imageHeight ?? null) : null,
    replyTo: message.replyTo?.messageId
      ? {
          messageId: String(message.replyTo.messageId),
          senderName: message.replyTo.senderName,
          type: message.replyTo.type,
          preview: message.replyTo.preview ?? '',
        }
      : null,
    mentions: (message.mentions ?? []).map((m) => ({ id: String(m.userId), name: m.name })),
    clientId: message.clientId ?? null,
    sender: populated
      ? { id: String(sender._id), name: sender.name, employeeId: sender.employeeId, role: sender.role }
      : { id: String(sender), name: 'Unknown', employeeId: '', role: null },
    createdAt: message.createdAt,
  };
}

export function toNotification(notification) {
  const payload = notification.payload ?? {};
  return {
    id: String(notification._id),
    type: notification.type,
    payload: {
      roomId: payload.roomId ?? null,
      flightNumber: payload.flightNumber ?? null,
      flightDate: payload.flightDate ?? null,
      origin: payload.origin ?? null,
      destination: payload.destination ?? null,
      scheduledDeparture: payload.scheduledDeparture ?? null,
      assignedBy: payload.assignedBy ?? null,
      removedBy: payload.removedBy ?? null,
      mentionedBy: payload.mentionedBy ?? null,
      messageId: payload.messageId ?? null,
    },
    readAt: notification.readAt ?? null,
    createdAt: notification.createdAt,
  };
}

export function toMonitorRoom({ room, checklist, pendingLabels, lastUpdate, minutesToDeparture, delayed }) {
  return {
    room: toPublicRoom(room),
    checklist,
    pendingLabels,
    lastUpdate,
    minutesToDeparture,
    delayed,
  };
}

const person = (u) =>
  u && typeof u === 'object' && u.name !== undefined
    ? { id: String(u._id), name: u.name, employeeId: u.employeeId }
    : null;

/** Row of the archive list: the room plus who/when archived and what it holds. */
export function toArchiveListItem({ room, archivedBy, checklist, messageCount, voiceCount, memberCount }) {
  return {
    ...toPublicRoom(room),
    archivedBy: archivedBy ?? null,
    checklist,
    messageCount,
    voiceCount,
    memberCount,
  };
}

/** Everyone who was ever in the room (removed members are kept, with removedAt). */
export function toArchiveMember(row) {
  const user = row.userId;
  return {
    userId: String(user._id),
    name: user.name,
    employeeId: user.employeeId,
    role: user.role,
    assignedAt: row.assignedAt,
    assignedBy: row.assignedBy?.name ?? null,
    removedAt: row.removedAt ?? null,
  };
}

/** A manager's undo, read from the audit log. */
export function toUndoRecord(log) {
  const m = log.metadata ?? {};
  return {
    id: String(log._id),
    itemId: String(log.entityId),
    label: m.label ?? '',
    reason: m.reason ?? '',
    undoneBy: person(log.actorId),
    undoneAt: log.createdAt,
    previouslyCompletedBy: m.previouslyCompletedBy?.employeeId ?? null,
    previouslyCompletedAt: m.previouslyCompletedAt ?? null,
  };
}
