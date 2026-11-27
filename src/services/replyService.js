import Message from '../models/Message.js';
import { MESSAGE_TYPE, REPLY_PREVIEW_LENGTH } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';

/**
 * Turns "reply to message <id>" into the small copy stored on the new message.
 * The message must exist in THIS room (a reply can never point into another room).
 * Returns null when there is no reply. Voice notes and photos have no text, so their preview is
 * empty and the browser shows "Voice note" / "Photo" instead.
 */
export async function resolveReply(room, replyToId) {
  if (!replyToId) return null;
  await connectDB();
  const target = await Message.findOne({ _id: replyToId, roomId: room._id })
    .select('senderId type body')
    .populate('senderId', 'name');
  if (!target) throw new ApiError(400, 'The message you are replying to could not be found');

  let preview = '';
  if (target.type === MESSAGE_TYPE.TEXT) {
    const flat = (target.body ?? '').replace(/\s+/g, ' ').trim();
    preview = flat.length > REPLY_PREVIEW_LENGTH ? `${flat.slice(0, REPLY_PREVIEW_LENGTH).trimEnd()}…` : flat;
  }
  return {
    messageId: target._id,
    senderName: target.senderId?.name ?? 'Unknown',
    type: target.type,
    preview,
  };
}
