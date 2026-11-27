import Message from '../models/Message.js';
import { MESSAGE_TYPE, VOICE_MAX_SECONDS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { consumeRateLimit } from '../lib/rateLimit.js';
import { deleteVoiceAsset, isCloudinaryConfigured, uploadVoiceBuffer } from '../lib/cloudinary.js';
import { VOICE_TOLERANCE_SECONDS } from '../lib/validators/voice.js';
import { resolveReply } from './replyService.js';
import { emitMessageNew } from './realtimeService.js';

const WHO = 'name employeeId role';

export const VOICE_RATE = Object.freeze({ limit: 10, windowSeconds: 60 });

const findByClientId = (room, actor, clientId) =>
  Message.findOne({ roomId: room._id, senderId: actor._id, clientId }).populate('senderId', WHO);

function resolveDuration(cloudinaryDuration, clientDuration) {
  const fromCloudinary = Number(cloudinaryDuration);
  if (Number.isFinite(fromCloudinary) && fromCloudinary > 0) return fromCloudinary;
  const fromClient = Number(clientDuration);
  if (Number.isFinite(fromClient) && fromClient > 0) return fromClient;
  return null;
}

export async function sendVoiceMessage(actor, room, { buffer, clientId, clientDuration, replyTo: replyToId }) {
  await connectDB();

  if (clientId) {
    const existing = await findByClientId(room, actor, clientId);
    if (existing) return { message: existing, created: false };
  }

  const replyTo = await resolveReply(room, replyToId); // before the upload: a bad reply must not leave a file behind

  if (!isCloudinaryConfigured()) {
    throw new ApiError(503, 'Voice notes are not available right now (storage is not configured)');
  }

  const limit = await consumeRateLimit(`voice:${actor._id}:${room._id}`, VOICE_RATE);
  if (!limit.allowed) {
    throw new ApiError(429, 'You are sending voice notes too fast. Wait a moment and try again.', {
      headers: { 'Retry-After': String(limit.retryAfterSeconds) },
    });
  }

  let upload;
  try {
    upload = await uploadVoiceBuffer(buffer);
  } catch (error) {
    console.error('[voice] upload failed:', error?.message ?? error);
    throw new ApiError(502, 'Could not store the voice note. Please try again.');
  }

  const duration = resolveDuration(upload.duration, clientDuration);
  if (duration === null) {
    await deleteVoiceAsset(upload.public_id);
    throw new ApiError(400, 'Could not read the length of this recording');
  }
  if (duration > VOICE_MAX_SECONDS + VOICE_TOLERANCE_SECONDS) {
    await deleteVoiceAsset(upload.public_id);
    throw new ApiError(400, `Voice notes can be at most ${VOICE_MAX_SECONDS} seconds`);
  }

  let message;
  try {
    message = await Message.create({
      roomId: room._id,
      senderId: actor._id,
      type: MESSAGE_TYPE.VOICE,
      body: '',
      audioPublicId: upload.public_id,
      audioDuration: Math.round(duration * 10) / 10,
      ...(replyTo ? { replyTo } : {}),
      ...(clientId ? { clientId } : {}),
    });
  } catch (error) {
    await deleteVoiceAsset(upload.public_id);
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
