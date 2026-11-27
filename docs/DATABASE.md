# Database design (Phase 2)

MongoDB + Mongoose. Collection names are set explicitly so they match this document in Atlas/Compass.

| Collection | Model | Purpose | Indexes |
|---|---|---|---|
| `users` | User | Accounts (manager creates all) | unique `employeeId`, unique `email`, `(role, isActive)` |
| `refreshTokens` | RefreshToken | Rotating refresh tokens (hash only) | unique `tokenHash`, `userId`, `familyId`, **TTL** `expiresAt` |
| `flightRooms` | FlightRoom | One room = one turnaround | **unique `(flightNumber, flightDate)`**, `status`, `(flightDate, status)`, `(status, scheduledDeparture)`, `(status, deletedAt, archivedAt)` |
| `roomMembers` | RoomMember | Staff assignment (soft remove via `removedAt`) | **unique `(roomId, userId)`**, `(userId, removedAt)` |
| `checklistTemplates` | ChecklistTemplate | Manager-editable standard items | `(isActive, sortOrder)` |
| `roomChecklistItems` | RoomChecklistItem | Per-room snapshot of the template | `roomId` |
| `messages` | Message | TEXT / VOICE chat messages | `(roomId, _id)`, unique partial `(roomId, senderId, clientId)` |
| `roomReads` | RoomRead | Last-read pointer for unread counters | unique `(roomId, userId)` |
| `auditLogs` | AuditLog | Who did what, when | `(entity, entityId, createdAt)`, `(actorId, createdAt)`, `createdAt` |
| `notifications` | Notification | Optional in-app notifications | `(userId, readAt, createdAt)` |
| `rateLimits` | RateLimit | DB-backed rate limiting | unique `key`, **TTL** `expiresAt` |

## Rules enforced at schema level
- `flightNumber`: 2-8 uppercase letters/digits (`SA849`); `flightDate`: `YYYY-MM-DD`; airport codes: 3-4 letters.
- `email` format; `passwordHash` is `select: false` and removed from JSON output.
- `Message`: optional `clientId` (made by the sender's browser) makes a retried send idempotent; TEXT requires `body` (max 1000 chars); VOICE requires `audioPublicId` (Cloudinary public ID, never a URL); duration capped at 60s (+5s tolerance).
- `RoomChecklistItem`: `DONE` requires `completedBy` + `completedAt`; `PENDING` must have neither.
- `FlightRoom`: `ARCHIVED` requires `archivedAt` + `archivedBy`.
- These validators run on `create`/`save`/`insertMany`. Atomic `findOneAndUpdate` calls (e.g. checklist completion in Phase 9) bypass them by design, so those services must set the fields together.

- `User.passwordChangedAt` invalidates older access tokens; `User.lastLoginAt` is set on login (added in Phase 3).

## Design notes
- The `(flightNumber, flightDate)` unique index is **partial** (Phase 14): it only covers rooms with `deletedAt: null`, so a manager can re-create a flight after deleting its archive. Index name `flightNumber_1_flightDate_1_live`. Existing databases pick it up with `npm run seed` (it drops the old full unique index and builds the new one).
- Phase 14 added `flightRooms.deletedBy` and `flightRooms.mediaPurgedAt` (set by the purge cron once a deleted room's voice recordings are gone from Cloudinary) plus an index `(deletedAt, mediaPurgedAt)` for the cron.
- Seed data: 1 manager, 1 supervisor, Arun/Bala/Charan (staff), 8-item default checklist, sample room `SA849` for today (UTC date). Seed password: `FlightTalk@123` (override with `SEED_PASSWORD`).
