import { z } from 'zod';
import { EMAIL_REGEX, ROLE_VALUES } from '../../models/constants.js';
import { passwordSchema } from '../password.js';

const name = z.string().trim().min(1, 'Name is required').max(100, 'Name is too long');
const employeeId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{3,20}$/, 'Employee ID must be 3-20 letters, numbers, - or _');
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .refine((v) => EMAIL_REGEX.test(v), 'Enter a valid email address');
const role = z.enum(ROLE_VALUES, { error: 'Role must be MANAGER, SUPERVISOR or STAFF' });
const department = z.string().trim().max(100, 'Department is too long');

// strictObject: unknown keys (isActive, passwordHash, ...) are rejected, never silently applied.
export const createUserSchema = z.strictObject({
  name,
  employeeId,
  email,
  role,
  department: department.default(''),
  // Optional: when omitted the server generates one and returns it once.
  temporaryPassword: passwordSchema.optional(),
});

export const updateUserSchema = z
  .strictObject({
    name: name.optional(),
    email: email.optional(),
    role: role.optional(),
    department: department.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const statusSchema = z.strictObject({
  isActive: z.boolean({ error: 'isActive must be true or false' }),
});

export const resetPasswordSchema = z.strictObject({
  temporaryPassword: passwordSchema.optional(),
});

export const listUsersQuerySchema = z.object({
  role: role.optional(),
  search: z.string().trim().max(60, 'Search is too long').optional(),
  active: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
