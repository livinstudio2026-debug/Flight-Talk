import { z } from 'zod';
import { MAX_MENTIONS, MESSAGE_MAX_LENGTH } from '../../models/constants.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const objectId = z.string().regex(OBJECT_ID, 'Invalid id');

// Control characters (except tab and newline) and the invisible "bidi override" marks that can make
// a message read differently from what it says (e.g. U+202E reverses text). Removed, never stored.
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

/** Plain text only: normalise line breaks, drop unsafe characters, trim. React escapes it on screen. */
export const cleanMessageText = (value) =>
  value.replace(/\r\n?/g, '\n').replace(UNSAFE_CHARS, '').trim();

export const sendMessageSchema = z.strictObject({
  body: z
    .string({ error: 'Message is required' })
    .transform(cleanMessageText)
    .pipe(
      z
        .string()
        .min(1, 'Message cannot be empty')
        .max(MESSAGE_MAX_LENGTH, `Message is too long (max ${MESSAGE_MAX_LENGTH} characters)`),
    ),
  // Random id made by the sender's browser; lets a retry return the saved message instead of a copy.
  clientId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid clientId')
    .optional(),
  // Ids of the people tagged with @name. The server re-checks each one (room member + "@name" in text).
  // Id of the message being replied to (must be in the same room; the server checks).
  replyTo: objectId.optional(),
  mentions: z.array(objectId).max(MAX_MENTIONS, `You can tag at most ${MAX_MENTIONS} people`).optional(),
});

// `before`: older page (scrolling up). `after`: everything newer than the last message I have
// (catching up after a reconnect). Never both.
export const listMessagesQuerySchema = z
  .object({
    before: objectId.optional(),
    after: objectId.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .refine((v) => !(v.before && v.after), 'Use either before or after, not both');

export const markReadSchema = z.strictObject({
  lastMessageId: objectId.optional(), // omitted = "everything up to the newest message"
});
