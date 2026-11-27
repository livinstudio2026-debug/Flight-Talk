import { ROLES } from '../models/constants.js';

/** Where each role lands after login. */
export function roleHome(role) {
  return role === ROLES.STAFF ? '/my-flights' : '/dashboard';
}

/** Only allow same-site relative redirects (blocks open redirects like //evil.com). */
export function safeNext(value) {
  if (typeof value !== 'string') return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value;
}
