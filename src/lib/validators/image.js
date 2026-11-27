import { z } from 'zod';

export { IMAGE_MAX_BYTES } from '../../models/constants.js';

export const imageFieldsSchema = z.strictObject({
  replyTo: z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid replyTo').optional(),
  clientId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid clientId')
    .optional(),
});
