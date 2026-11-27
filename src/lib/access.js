// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import FlightRoom from '../models/FlightRoom.js';
import RoomMember from '../models/RoomMember.js';
import { ROLES, ROOM_STATUS } from '../models/constants.js';
import { connectDB } from './db.js';
import { ApiError } from './errors.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** Same message for "does not exist" and "not yours": never reveal which rooms exist. */
const roomNotFound = () => new ApiError(404, 'Room not found');

/**
 * Role gate. Throws 403 unless the user has one of the given roles.
 *   requireRole(user, ROLES.MANAGER)
 *   requireRole(user, ROLES.MANAGER, ROLES.SUPERVISOR)
 */
export function requireRole(user, ...roles) {
  const allowed = roles.flat();
  if (!user || !allowed.includes(user.role)) {
    throw new ApiError(403, 'You do not have permission to perform this action');
  }
}

/**
 * Room gate shared by every room-scoped Route Handler (and, later, the Pusher
 * auth endpoint and the media route). Returns { room, membership }.
 *
 *  - Soft-deleted or unknown rooms: 404 for everyone.
 *  - Manager / Supervisor: every room. Archived rooms are read-only (409 on write),
 *    unless the caller opts in with `allowArchivedWrite` (e.g. manager deleting an archive).
 *  - Staff: need an active roomMembers row (removedAt null) AND an ACTIVE room.
 *    Anything else is a 404, so staff cannot probe which rooms exist.
 */
export async function requireRoomAccess(user, roomId, { write = false, allowArchivedWrite = false } = {}) {
  if (typeof roomId !== 'string' || !OBJECT_ID.test(roomId)) throw roomNotFound();

  await connectDB();
  const room = await FlightRoom.findOne({ _id: roomId, deletedAt: null });
  if (!room) throw roomNotFound();

  if (user.role === ROLES.MANAGER || user.role === ROLES.SUPERVISOR) {
    if (write && room.status !== ROOM_STATUS.ACTIVE && !allowArchivedWrite) {
      throw new ApiError(409, 'This room is archived and read-only');
    }
    return { room, membership: null };
  }

  if (user.role === ROLES.STAFF) {
    const membership = await RoomMember.findOne({ roomId: room._id, userId: user._id, removedAt: null });
    if (!membership) throw roomNotFound();
    if (room.status !== ROOM_STATUS.ACTIVE) throw roomNotFound(); // staff cannot read archives
    return { room, membership };
  }

  throw new ApiError(403, 'You do not have permission to perform this action');
}
