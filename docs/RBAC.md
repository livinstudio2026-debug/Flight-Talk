# Authorization / RBAC (Phase 4)

All checks run **server-side**. UI hiding (`useRole`, `<RoleGuard>`) is cosmetic.

## Building blocks (`src/lib`)
| Function | File | Behaviour |
|---|---|---|
| `requireUser(request)` | `auth.js` | Verifies the access cookie, loads the user, rejects inactive users -> 401 |
| `requireRole(user, ...roles)` | `access.js` | Role gate -> 403 |
| `requireRoomAccess(user, roomId, { write, allowArchivedWrite })` | `access.js` | Room gate, returns `{ room, membership }` |
| `withAuth(handler, { roles, room })` | `withAuth.js` | Runs the whole pipeline for a Route Handler and maps errors to JSON |

`access.js` has no Next.js imports, so scripts and tests can call it directly.

## Room access rules
| Caller | Live room | Archived room | Soft-deleted / unknown / bad id |
|---|---|---|---|
| Manager, Supervisor | read + write | read only (write -> 409) | 404 |
| Staff, currently assigned (`removedAt` null) | read + write | 404 | 404 |
| Staff, not assigned or removed | 404 | 404 | 404 |

- Staff always get the **same 404** for "not yours" and "does not exist", so rooms cannot be probed.
- `allowArchivedWrite` exists for actions that must write to an archive. Phase 14 did not need it: archive and delete are role-gated to managers and decide on the room status inside the service (atomic update).
- Assignment changes apply on the very next request (the check reads `roomMembers` every time).

## Using `withAuth`
```js
// manager-only endpoint
export const POST = withAuth(async (request, { user }) => { ... }, { roles: [ROLES.MANAGER] });

// room-scoped read, any role that has access
export const GET = withAuth(async (_req, { user, room, membership }) => { ... }, { room: { param: 'roomId' } });

// room-scoped write (staff must be assigned, room must be ACTIVE)
export const POST = withAuth(handler, { room: { param: 'roomId', write: true } });
```
`withAuth` also applies the same-origin (CSRF) check to every non-GET method. The Pusher auth endpoint (Phase 10) and media route (Phase 12) call `requireRoomAccess` the same way.

## Pages and client
- `requirePageUser({ roles })` (`pageAuth.js`): Server Component guard that redirects to `/login`, `/change-password`, or the user's own home page.
- `useRole()` -> `{ role, isManager, isSupervisor, isStaff, isManagerOrSupervisor, hasRole(...) }`.
- `<RoleGuard allow={[ROLES.MANAGER]} fallback={...}>` hides UI for other roles.

## Endpoint shipped in this phase
`GET /api/rooms/[roomId]` (read-only room detail). Phase 6 extends it. It exists now so the access rules can be tested over REST.

## Manager-only endpoints (Phase 5)
`/api/users/**` is gated with `withAuth(handler, { roles: [ROLES.MANAGER] })`. See [`USERS.md`](USERS.md).
`withAuth` also rejects users who still have a temporary password (403) unless the route sets `allowPasswordChange: true`.

## Room endpoints (Phase 6)
`POST /api/rooms` and `PATCH /api/rooms/[roomId]` require MANAGER or SUPERVISOR; `GET /api/rooms` and `GET /api/rooms/[roomId]` follow the access rules above. See [`ROOMS.md`](ROOMS.md).
