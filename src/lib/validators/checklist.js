import { z } from 'zod';

// strictObject: unknown keys are rejected. A reason is mandatory so every undo can be explained later.
export const undoChecklistSchema = z.strictObject({
  reason: z
    .string({ error: 'A reason is required' })
    .trim()
    .min(3, 'Give a short reason (at least 3 characters)')
    .max(300, 'Reason is too long (max 300 characters)'),
});
