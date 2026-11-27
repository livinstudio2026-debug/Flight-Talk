import { z } from 'zod';

const label = z.string().trim().min(1, 'Label is required').max(120, 'Label is too long (max 120)');
const description = z.string().trim().max(500, 'Description is too long (max 500)');

// strictObject: unknown keys (sortOrder, ...) are rejected. Order only changes via /reorder.
export const createTemplateSchema = z.strictObject({
  label,
  description: description.default(''),
});

export const updateTemplateSchema = z
  .strictObject({
    label: label.optional(),
    description: description.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const reorderTemplatesSchema = z.strictObject({
  ids: z
    .array(z.string().trim().regex(/^[a-f0-9]{24}$/i, 'Invalid checklist item id'), {
      error: 'ids must be a list of checklist item ids',
    })
    .min(1, 'Provide the full list of active item ids')
    .max(200, 'Too many items')
    .refine((ids) => new Set(ids.map((i) => i.toLowerCase())).size === ids.length, 'ids must not repeat'),
});

export const listTemplatesQuerySchema = z.object({
  active: z.enum(['true', 'false']).optional(),
});
