import Message from '../models/Message.js';
import { MESSAGE_TYPE, ROLES } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { requireRoomAccess } from '../lib/access.js';
import { signedImageUrl, signedVoiceUrl } from '../lib/cloudinary.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const NOT_CONFIGURED = 'Media is not available right now (storage is not configured)';

/**
 * Signed link for a voice note OR a photo (GET /api/media/[messageId]).
 * Same room access rules as the chat itself; nothing public is ever stored or exposed.
 * Returns { url, kind } where kind is 'voice' | 'image'.
 */
export async function resolveMediaUrl(user, messageId, { thumb = false } = {}) {
  if (typeof messageId !== 'string' || !OBJECT_ID.test(messageId)) {
    throw new ApiError(404, 'Media not found');
  }
  await connectDB();

  const message = await Message.findOne({
    _id: messageId,
    type: { $in: [MESSAGE_TYPE.VOICE, MESSAGE_TYPE.IMAGE] },
  }).select('roomId type audioPublicId imagePublicId');
  const publicId = message?.type === MESSAGE_TYPE.IMAGE ? message.imagePublicId : message?.audioPublicId;
  if (!publicId) throw new ApiError(404, 'Media not found');

  try {
    await requireRoomAccess(user, String(message.roomId));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && user.role === ROLES.STAFF) {
      throw new ApiError(403, 'You do not have access to this file');
    }
    throw error;
  }

  const isImage = message.type === MESSAGE_TYPE.IMAGE;
  const url = isImage ? signedImageUrl(publicId, { thumb }) : signedVoiceUrl(publicId);
  if (!url) throw new ApiError(503, NOT_CONFIGURED);
  return { url, kind: isImage ? 'image' : 'voice' };
}
