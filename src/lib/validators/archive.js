import { z } from 'zod';
import { flightDate } from './room.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

// `from` / `to` are flight dates (YYYY-MM-DD), both ends included.
export const listArchivesQuerySchema = z
  .object({
    search: z.string().trim().max(40, 'Search is too long').optional(),
    from: flightDate.optional(),
    to: flightDate.optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"From" date must not be after "To" date',
    path: ['to'],
  });

// Older page of an archived room's chat (scrolling up in the viewer).
export const archiveMessagesQuerySchema = z.object({
  before: z.string().regex(OBJECT_ID, 'Invalid id').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// Deleting needs the flight number typed back (the browser asks for it; the server insists too).
export const deleteArchiveSchema = z.strictObject({
  confirmFlightNumber: z
    .string({ error: 'Type the flight number to confirm' })
    .trim()
    .toUpperCase()
    .min(1, 'Type the flight number to confirm'),
});
