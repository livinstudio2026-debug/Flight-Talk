import { z } from 'zod';
import { VOICE_MAX_SECONDS } from '../../models/constants.js';

export const VOICE_MAX_BYTES = 2 * 1024 * 1024;
export const VOICE_TOLERANCE_SECONDS = 2;

export const voiceFieldsSchema = z.strictObject({
  replyTo: z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid replyTo').optional(),
  clientId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid clientId')
    .optional(),
  duration: z.coerce
    .number()
    .min(0, 'Invalid duration')
    .max(VOICE_MAX_SECONDS + VOICE_TOLERANCE_SECONDS, `Voice notes can be at most ${VOICE_MAX_SECONDS} seconds`)
    .optional(),
});
