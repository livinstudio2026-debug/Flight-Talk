import { ApiError, assertSameOrigin, route } from './http.js';
import { requireUser } from './auth.js';
import { requireRole, requireRoomAccess } from './access.js';

/**
 * Wraps a Route Handler with the whole authorization pipeline:
 *   same-origin check (mutating methods) -> requireUser -> requireRole -> requireRoomAccess
 * and maps thrown ApiErrors to JSON responses.
 *
 *   export const GET = withAuth(
 *     async (request, { user, room, membership, params }) => json({ ... }),
 *     { roles: [ROLES.MANAGER], room: { param: 'roomId', write: false } },
 *   );
 *
 * `roles` and `room` are both optional. With neither, any signed-in active user passes.
 *
 * Users still on a temporary password (mustChangePassword) are blocked with 403 everywhere
 * except routes that opt in with `allowPasswordChange: true` (/api/auth/me, change-password).
 */
export function withAuth(handler, { roles, room, allowPasswordChange = false } = {}) {
  return route(async (request, context) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) assertSameOrigin(request);

    const user = await requireUser(request);
    if (user.mustChangePassword && !allowPasswordChange) {
      throw new ApiError(403, 'You must change your temporary password before continuing');
    }
    if (roles?.length) requireRole(user, ...roles);

    const params = (await context?.params) ?? {};
    const access = room
      ? await requireRoomAccess(user, params[room.param ?? 'roomId'], {
          write: Boolean(room.write),
          allowArchivedWrite: Boolean(room.allowArchivedWrite),
        })
      : {};

    return handler(request, { user, params, ...access });
  });
}
