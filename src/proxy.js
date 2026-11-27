// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import { NextResponse } from 'next/server';
import { verifyAccessToken } from './lib/jwt.js';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './lib/authConfig.js';

// Coarse gate only: "is there a validly signed access token?". The authoritative
// checks (active user, role, room access) always happen in Route Handlers / layouts.
const PUBLIC_PATHS = ['/login', '/refresh', '/status'];

export async function proxy(request) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.includes(pathname)) return NextResponse.next();

  const payload = await verifyAccessToken(request.cookies.get(ACCESS_COOKIE)?.value);
  if (payload) return NextResponse.next();

  const next = encodeURIComponent(`${pathname}${search}`);
  const hasRefresh = Boolean(request.cookies.get(REFRESH_COOKIE)?.value);
  // Access token missing/expired but a refresh token exists: renew silently first.
  const target = hasRefresh ? `/refresh?next=${next}` : `/login?next=${next}`;
  return NextResponse.redirect(new URL(target, request.url));
}

export const config = {
  // Pages only: skip API routes (they authenticate themselves), Next internals and files.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
