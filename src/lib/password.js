import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { BCRYPT_COST } from './authConfig.js';

/** Password policy: 8+ chars, upper + lower + digit, max 72 bytes (bcrypt limit). */
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((v) => /[a-z]/.test(v), 'Password needs a lowercase letter')
  .refine((v) => /[A-Z]/.test(v), 'Password needs an uppercase letter')
  .refine((v) => /\d/.test(v), 'Password needs a number')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long (max 72 bytes)');

export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_COST);
export const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Compared against when the account does not exist, so response time doesn't reveal it.
let dummyHashPromise;
export function dummyHash() {
  dummyHashPromise ??= bcrypt.hash('not-a-real-password', BCRYPT_COST);
  return dummyHashPromise;
}

/**
 * Random temporary password (12 chars) that always satisfies passwordSchema.
 * Ambiguous characters (0/O, 1/l/I) are left out so it can be read out or typed from a note.
 */
export function generateTemporaryPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (set) => set[crypto.randomInt(set.length)];

  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
