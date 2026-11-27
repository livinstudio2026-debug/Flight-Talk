import { z } from 'zod';
import {
  AIRPORT_CODE_REGEX,
  FLIGHT_DATE_REGEX,
  FLIGHT_NUMBER_REGEX,
  ROOM_STATUS_VALUES,
} from '../../models/constants.js';

const flightNumber = z
  .string()
  .trim()
  .toUpperCase()
  .regex(FLIGHT_NUMBER_REGEX, 'Flight number must be 2-8 letters/digits, e.g. SA849');

const isRealDate = (value) => {
  if (!FLIGHT_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
export const flightDate = z
  .string()
  .trim()
  .refine(isRealDate, 'Flight date must be a real date as YYYY-MM-DD');

// Optional airport code: blank is allowed, otherwise IATA (3) or ICAO (4) letters.
const airport = (label) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === '' || AIRPORT_CODE_REGEX.test(v),
      `${label} must be a 3-4 letter airport code`,
    );

// ISO-8601 instant (e.g. 2026-12-01T09:30:00.000Z). The browser converts local time to this.
const scheduledDeparture = z.iso
  .datetime({ offset: true, error: 'Scheduled departure must be a valid date and time' })
  .transform((v) => new Date(v));

const differentAirports = (v) => !v.origin || !v.destination || v.origin !== v.destination;
const differentMessage = {
  message: 'Origin and destination must be different',
  path: ['destination'],
};

// strictObject: unknown keys (status, createdBy, deletedAt, ...) are rejected, never applied.
export const createRoomSchema = z
  .strictObject({
    flightNumber,
    flightDate,
    origin: airport('Origin').default(''),
    destination: airport('Destination').default(''),
    scheduledDeparture,
  })
  .refine(differentAirports, differentMessage);

export const updateRoomSchema = z
  .strictObject({
    flightNumber: flightNumber.optional(),
    flightDate: flightDate.optional(),
    origin: airport('Origin').optional(),
    destination: airport('Destination').optional(),
    scheduledDeparture: scheduledDeparture.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update')
  .refine(differentAirports, differentMessage);

export const listRoomsQuerySchema = z.object({
  status: z.enum(ROOM_STATUS_VALUES).optional(),
  date: flightDate.optional(),
  search: z.string().trim().max(40, 'Search is too long').optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
