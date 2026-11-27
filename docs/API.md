# API reference

All endpoints live under `/api`, return JSON, and are served by Next.js Route Handlers
(`src/app/api/**/route.js`). Responses are never cached (`Cache-Control: no-store`).

## Conventions

| Topic | Rule |
|---|---|
| Auth | Two httpOnly cookies, `ft_access` (15 min) and `ft_refresh` (7 days, rotating). The browser client refreshes silently on a 401. |
| CSRF | Every non-GET request must be same-origin (`Origin` header checked) on top of `SameSite=Lax` cookies. |
| Errors | `{ "error": { "message": "...", "details": [{ "field", "message" }] } }` with the status codes below. |
| Validation | Zod schemas (`src/lib/validators`). Unknown fields are rejected on user endpoints. |
| Temporary password | A user with `mustChangePassword` gets **403** everywhere except `GET /api/auth/me` and `POST /api/auth/change-password`. |
| Room access | "Room access" below = `requireRoomAccess`: managers/supervisors see every room; staff only rooms they are currently assigned to; anything else is the same **404**. Archived rooms are read-only (**409** on write) and hidden from staff. |

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Not signed in / session expired / wrong credentials |
| 403 | Signed in but not allowed (role, temporary password, cross-origin) |
| 404 | Not found, **or** not yours (never reveals which) |
| 409 | Conflict (duplicate, archived room, last manager protected) |
| 423 | Sign-in locked (see [AUTH.md](AUTH.md)) |
| 429 | Rate limited (`Retry-After` header set) |

## Authentication

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | public | `{ identifier, password }` (employee ID or email). Sets cookies. 401 wrong, 423 locked, 429 throttled, 403 deactivated. |
| POST | `/api/auth/refresh` | cookie | Rotates the refresh token. Replaying an old token revokes the whole session family. |
| POST | `/api/auth/logout` | cookie | Revokes the session family, clears cookies. |
| GET | `/api/auth/me` | any signed-in | Current user (allowed while on a temporary password). |
| POST | `/api/auth/change-password` | any signed-in | `{ currentPassword, newPassword }`. Signs out every other device. |

## Users (staff management) - MANAGER only

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/users` | List with `search`, `role`, `active`, `page`, `limit`. Includes `isLocked`. |
| POST | `/api/users` | Create. Returns a one-time temporary password unless one was supplied. |
| GET | `/api/users/{id}` | One user. |
| PATCH | `/api/users/{id}` | Change name, email, role, department. The last active manager cannot be demoted. |
| PATCH | `/api/users/{id}/status` | `{ isActive }`. Deactivating signs them out at once. |
| POST | `/api/users/{id}/reset-password` | New temporary password; ends all their sessions; lifts any lockout. |
| POST | `/api/users/{id}/unlock` | **Unlock account**: clears the account lock and every per-IP lockout. Audited. |

## Flight rooms

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/rooms` | any | Rooms the caller may see, with checklist progress, head-count and unread count. |
| POST | `/api/rooms` | MANAGER, SUPERVISOR | Create a room (copies the active checklist template). 409 if that flight/date exists. |
| GET | `/api/rooms/{roomId}` | room access | Room detail. |
| PATCH | `/api/rooms/{roomId}` | MANAGER, SUPERVISOR | Edit departure time, airports. Active rooms only. |
| POST | `/api/rooms/{roomId}/archive` | MANAGER | Archive: staff lose access immediately, everyone assigned is notified. |
| GET | `/api/rooms/{roomId}/members` | MANAGER | Current team. |
| POST | `/api/rooms/{roomId}/members` | MANAGER | Assign people (`userIds`). |
| DELETE | `/api/rooms/{roomId}/members/{userId}` | MANAGER | Remove a person (soft remove). |
| GET | `/api/rooms/{roomId}/assignable` | MANAGER | Active staff/supervisors not yet in the room. |

## Checklist

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/rooms/{roomId}/checklist` | room access | Items + `{ total, done, pending }`. |
| POST | `/api/rooms/{roomId}/checklist/{itemId}/complete` | room access (active room) | Tick an item. Atomic: simultaneous taps have exactly one winner; response has `changed`. |
| POST | `/api/rooms/{roomId}/checklist/{itemId}/undo` | MANAGER | `{ reason }`. Resets the item; reason and previous completer go to the audit log. |
| GET / POST | `/api/checklist-templates` | MANAGER | List / add a template item. |
| PATCH | `/api/checklist-templates/reorder` | MANAGER | Save a new order. |
| PATCH / DELETE | `/api/checklist-templates/{id}` | MANAGER | Edit / disable an item. Existing rooms keep their copy. |

## Chat

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/rooms/{roomId}/messages` | room access | Newest page; `before=<id>` for older, `after=<id>` to catch up. |
| POST | `/api/rooms/{roomId}/messages` | room access (active) | `{ body, clientId?, mentions?, replyTo? }`. **Idempotent per `clientId`**: a resend after a dropped connection returns the saved message, never a duplicate (this is what the offline queue relies on). |
| POST | `/api/rooms/{roomId}/messages/voice` | room access (active) | Multipart `audio`, `duration`, `clientId?`, `replyTo?`. Max 60 s, format sniffed server-side. |
| POST | `/api/rooms/{roomId}/messages/image` | room access (active) | Multipart `image` (JPEG/PNG/WebP, 4 MB), `clientId?`, `replyTo?`. |
| POST | `/api/rooms/{roomId}/read` | room access | Move the caller's read pointer (unread badges). |
| GET | `/api/media/{messageId}` | room access | Redirects to a short-lived signed Cloudinary URL (`?size=thumb` for photos). |

## Dashboard, notifications, archives

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/dashboard/summary` | MANAGER, SUPERVISOR | Today's counters. |
| GET | `/api/monitoring/active` | MANAGER, SUPERVISOR | Live board: every active flight with progress and delay flag. |
| GET | `/api/notifications` | any | Caller's notifications + unread count. |
| POST | `/api/notifications/read` | any | Mark some or all read. |
| GET | `/api/archives` | MANAGER, SUPERVISOR | Search/filter archived flights. |
| GET | `/api/archives/{roomId}` | MANAGER, SUPERVISOR | Archive detail: checklist record, corrections, team. |
| GET | `/api/archives/{roomId}/messages` | MANAGER, SUPERVISOR | Read-only chat history. |
| DELETE | `/api/archives/{roomId}` | MANAGER | Soft-delete an archive (typed confirmation in the UI). |

## Real-time and operations

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/pusher/auth` | signed-in | Authorizes a private channel subscription (room access re-checked). |
| POST | `/api/pusher/user-auth` | signed-in | Lets the server close a user's live connections on role change / deactivation. |
| GET | `/api/health` | public | App + database ping. |
| GET | `/api/cron/purge-media` | `Authorization: Bearer $CRON_SECRET` | Daily: removes media of rooms deleted 30+ days ago (scheduled in `vercel.json`). |
