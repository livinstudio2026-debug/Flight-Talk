import { z } from 'zod';
import { FLIGHT_DATE_REGEX } from '../../models/constants.js';

const isRealDate = (value) => {
  if (!FLIGHT_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

export const summaryQuerySchema = z.object({
  date: z.string().trim().refine(isRealDate, 'Date must be a real date as YYYY-MM-DD').optional(),
});
