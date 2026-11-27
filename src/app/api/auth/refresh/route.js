import { ApiError, assertSameOrigin, errorResponse, json, route } from '@/lib/http';
import { clearAuthCookies, setAuthCookies } from '@/lib/cookies';
import { REFRESH_COOKIE } from '@/lib/authConfig';
import { toPublicUser } from '@/lib/auth';
import { refresh } from '@/services/authService';

export const POST = route(async (request) => {
  assertSameOrigin(request);
  try {
    const { user, session } = await refresh(request.cookies.get(REFRESH_COOKIE)?.value);
    return setAuthCookies(json({ user: toPublicUser(user) }), session);
  } catch (error) {
    // A failed refresh means the session is over: drop the stale cookies.
    if (error instanceof ApiError && error.status === 401) {
      return clearAuthCookies(errorResponse(error));
    }
    throw error;
  }
});
