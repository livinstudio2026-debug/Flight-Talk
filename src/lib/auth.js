import { cache } from 'react';
import { cookies } from 'next/headers';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { connectDB } from './db.js';
import { ACCESS_COOKIE } from './authConfig.js';
import { verifyAccessToken } from './jwt.js';
import { ApiError } from './http.js';

/**
 * Verifies an access token and loads the user. Returns null when the token is
 * invalid/expired, the user is gone or deactivated, or the password was changed
 * after the token was issued. Authoritative check (the proxy only checks signature).
 */
export async function getUserFromToken(token) {
  const payload = await verifyAccessToken(token);
  if (!payload?.sub || !mongoose.isValidObjectId(payload.sub)) return null;

  await connectDB();
  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) return null;
  if (user.passwordChangedAt && payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
    return null;
  }
  return user;
}

/** For Route Handlers: throws 401 unless the access cookie is valid. */
export async function requireUser(request) {
  const user = await getUserFromToken(request.cookies.get(ACCESS_COOKIE)?.value);
  if (!user) throw new ApiError(401, 'Not authenticated');
  return user;
}

/** For Server Components / layouts: returns the user or null. */
// React cache(): the layout AND the page both call this in the same request, so the user is
// loaded from MongoDB once instead of twice.
export const getServerUser = cache(async () => {
  const store = await cookies();
  return getUserFromToken(store.get(ACCESS_COOKIE)?.value);
});

/** The only user shape ever sent to the browser. */
export function toPublicUser(user) {
  return {
    id: String(user._id),
    employeeId: user.employeeId,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department ?? '',
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}
