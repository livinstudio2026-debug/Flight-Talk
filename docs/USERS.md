# Staff and user management (Phase 5)

Managers provision and control every account. There is no self-registration.
All endpoints are **MANAGER only** (403 for supervisors and staff) and live in `src/app/api/users/**`.
Business rules are in `src/services/userService.js`; input schemas in `src/lib/validators/user.js`.

## Endpoints

| Endpoint                              | Body / query                                                                 | Result                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `POST /api/users`                     | `name, employeeId, email, role, department?, temporaryPassword?`             | `201 { user, temporaryPassword? }`                          |
| `GET /api/users`                      | `?role=&search=&active=true\|false&page=&limit=` (limit max 100, default 20) | `{ users, pagination: { page, limit, total, totalPages } }` |
| `GET /api/users/[id]`                 |                                                                              | `{ user }`                                                  |
| `PATCH /api/users/[id]`               | any of `name, email, role, department`                                       | `{ user }`                                                  |
| `PATCH /api/users/[id]/status`        | `{ isActive: true\|false }`                                                  | `{ user }`                                                  |
| `POST /api/users/[id]/reset-password` | optional `{ temporaryPassword }`                                             | `{ user, temporaryPassword? }`                              |

- `temporaryPassword` in a response is returned **only when the server generated it**, and only once. It is never stored in plain text and never written to the audit log.
- Bodies are strict: unknown fields (`isActive`, `passwordHash`, `employeeId` on PATCH, ...) are rejected with 400, so nothing can be mass-assigned.
- `search` matches name, employee ID or email (case-insensitive, regex characters are escaped).
- Errors: 400 validation, 401 not signed in, 403 not a manager, 404 unknown/malformed id, 409 duplicate employee ID / email or a "last manager" violation.

## Rules

| Rule                                                        | Enforced as                                                                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New accounts start with `mustChangePassword = true`         | create + reset-password                                                                                                                                |
| A manager cannot deactivate themselves                      | 400                                                                                                                                                    |
| The last active manager cannot be demoted or deactivated    | 409 (checked before and re-checked after the write, so two managers acting at once cannot leave zero)                                                  |
| A manager cannot reset their own password here              | 400 (use _Change password_)                                                                                                                            |
| Employee ID is permanent                                    | not accepted by PATCH                                                                                                                                  |
| Deactivation takes effect immediately                       | `isActive` is checked on every request; all refresh tokens are revoked                                                                                 |
| Reset password                                              | new hash, `mustChangePassword = true`, `passwordChangedAt = now` (old access tokens die), refresh tokens revoked, lockout and login rate limit cleared |
| Reactivation                                                | clears failed-login counter and lockout                                                                                                                |
| Unlock (`POST /api/users/{id}/unlock`)                       | clears the account lock, the failed-login counter and every per-IP lockout / login throttle for that account; audited as `ACCOUNT_UNLOCKED`           |
| Deactivating an inactive user (or activating an active one) | no-op, 200, not audited again                                                                                                                          |

## Temporary-password enforcement (new in this phase)

Until now `mustChangePassword` only redirected pages. `withAuth` now also answers **403** to every API call from a
user who still has a temporary password, except `/api/auth/me` and `/api/auth/change-password`
(routes opt in with `withAuth(handler, { allowPasswordChange: true })`). Without this, a temporary password
would work as a permanent one for anyone calling the API directly.

## Audit log

`USER_CREATED`, `USER_UPDATED` (with `metadata.changes: { field: { from, to } }`), `USER_ACTIVATED`,
`USER_DEACTIVATED`, `PASSWORD_RESET`. Actor = the manager, entity = the affected user.

## UI

`/staff` (manager only; `Staff` link in the top bar): searchable, filterable, paginated table; **Add staff** dialog;
edit drawer; Activate/Deactivate and Reset password with confirmation; a one-time dialog for generated passwords.
Hiding buttons is cosmetic; the server enforces everything above.

## Phase 10 hook

Deactivation currently revokes refresh tokens and blocks the next request. Phase 10 adds
`pusher.terminateUserConnections(userId)` to `setUserStatus` so open real-time connections drop at once.
