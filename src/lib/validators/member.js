import { z } from 'zod';

const userId = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{24}$/i, 'Invalid user id');

// strictObject: unknown keys are rejected. Ids must be plain strings (no operator objects).
export const assignMembersSchema = z.strictObject({
  userIds: z
    .array(userId, { error: 'userIds must be a list of user ids' })
    .min(1, 'Select at least one person')
    .max(50, 'Assign at most 50 people at a time'),
});

export const assignableQuerySchema = z.object({
  search: z.string().trim().max(60, 'Search is too long').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
