import { ApiError } from '../errors.js';
import { CHANNEL_TYPES, parseChannel } from './channels.js';
import { requireRole, requireRoomAccess } from '../access.js';
import { ROLES } from '../../models/constants.js';

const denied = () => new ApiError(403, 'You are not allowed to subscribe to this channel');

/**
 * Decides whether `user` may subscribe to `channelName`. Throws ApiError(403) when not.
 * Shares requireRoomAccess with every room Route Handler, so a channel is never more open than
 * the REST API: removed staff, archived rooms (for staff) and unknown rooms are all refused.
 */
export async function assertChannelAccess(user, channelName) {
  const channel = parseChannel(channelName);
  if (!channel) throw denied();

  switch (channel.type) {
    case CHANNEL_TYPES.ROOM:
      try {
        await requireRoomAccess(user, channel.id);
      } catch (error) {
        // requireRoomAccess answers 404 so staff cannot probe rooms; over Pusher the answer is 403.
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) throw denied();
        throw error;
      }
      return;
    case CHANNEL_TYPES.MONITOR:
      try {
        requireRole(user, ROLES.MANAGER, ROLES.SUPERVISOR);
      } catch {
        throw denied();
      }
      return;
    case CHANNEL_TYPES.USER:
      if (channel.id !== String(user._id)) throw denied();
      return;
    default:
      throw denied();
  }
}
