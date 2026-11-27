import { assertSameOrigin, json, route } from '@/lib/http';
import { clearAuthCookies } from '@/lib/cookies';
import { REFRESH_COOKIE } from '@/lib/authConfig';
import { logout } from '@/services/authService';

export const POST = route(async (request) => {
  assertSameOrigin(request);
  await logout(request.cookies.get(REFRESH_COOKIE)?.value);
  return clearAuthCookies(json({ ok: true }));
});
