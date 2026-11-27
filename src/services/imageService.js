import Message from '../models/Message.js';
import { MESSAGE_TYPE } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { consumeRateLimit } from '../lib/rateLimit.js';
import { deleteImageAsset, isCloudinaryConfigured, uploadImageBuffer } from '../lib/cloudinary.js';
import { resolveReply } from './replyService.js';
import { emitMessageNew } from './realtimeService.js';

const WHO = 'name employeeId role';

// Per person, per room. Photos are heavier than text, so a lower limit than chat messages.
export const IMAGE_RATE = Object.freeze({ limit: 10, windowSeconds: 60 });

const findByClientId = (room, actor, clientId) =>
  Message.findOne({ roomId: room._id, senderId: actor._id, clientId }).populate('senderId', WHO);

/**
 * Saves a photo message, THEN tells the room. Same shape as sendVoiceMessage:
 * `room` comes from requireRoomAccess({ write: true }); the route already checked size, MIME type
 * and the file's first bytes. Idempotent per (room, sender, clientId).
 */
export async function sendImageMessage(actor, room, { buffer, clientId, replyTo: replyToId }) {
  await connectDB();

  if (clientId) {
    const existing = await findByClientId(room, actor, clientId);
    if (existing) return { message: existing, created: false };
  }

  const replyTo = await resolveReply(room, replyToId); // before the upload: a bad reply must not leave a file behind

  if (!isCloudinaryConfigured()) {
    throw new ApiError(503, 'Photos are not available right now (storage is not configured)');
  }

  const limit = await consumeRateLimit(`img:${actor._id}:${room._id}`, IMAGE_RATE);
  if (!limit.allowed) {
    throw new ApiError(429, 'You are sending photos too fast. Wait a moment and try again.', {
      headers: { 'Retry-After': String(limit.retryAfterSeconds) },
    });
  }

  let upload;
  try {
    upload = await uploadImageBuffer(buffer);
  } catch (error) {
    console.error('[image] upload failed:', error?.message ?? error);
    throw new ApiError(502, 'Could not store the photo. Please try again.');
  }

  let message;
  try {
    message = await Message.create({
      roomId: room._id,
      senderId: actor._id,
      type: MESSAGE_TYPE.IMAGE,
      body: '',
      imagePublicId: upload.public_id,
      imageWidth: upload.width ?? null,
      imageHeight: upload.height ?? null,
      ...(replyTo ? { replyTo } : {}),
      ...(clientId ? { clientId } : {}),
    });
  } catch (error) {
    await deleteImageAsset(upload.public_id);
    if (error?.code === 11000 && clientId) {
      const existing = await findByClientId(room, actor, clientId);
      if (existing) return { message: existing, created: false };
    }
    throw error;
  }

  await message.populate('senderId', WHO);
  await emitMessageNew({ actor, room, message });
  return { message, created: true };
}
