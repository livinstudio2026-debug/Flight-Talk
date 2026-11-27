# Archive and flight history (Phase 14)

FR-9: a manager closes a finished turnaround; the room is frozen, kept, searchable by managers and supervisors, and can be deleted by a manager.

## Lifecycle

```
ACTIVE --(manager: archive)--> ARCHIVED --(manager: delete, typed confirmation)--> soft-deleted
                                                                            \--(30 days later, cron)--> voice recordings removed from Cloudinary
```

| | Manager | Supervisor | Staff |
|---|---|---|---|
| Archive a room | yes | no (403) | no (403) |
| List / open archives | yes | yes | no (403) |
| Delete an archive | yes | no (403) | no (403) |

## API

| Route | Who | What |
|---|---|---|
| `POST /api/rooms/[roomId]/archive` | MANAGER | One atomic update `ACTIVE -> ARCHIVED` (`archivedAt`, `archivedBy`). Already archived -> 409 (so two managers clicking at once give one 200 and one 409). Returns the room and the checklist at that moment (`done/total/pending`). |
| `GET /api/archives?search=&from=&to=&page=&limit=` | MANAGER, SUPERVISOR | ARCHIVED, not deleted, newest archive first. `search` matches flight number or airport; `from`/`to` are flight dates (YYYY-MM-DD, both included). Per row: who archived, checklist done/total, message and voice counts, number of people ever assigned. |
| `GET /api/archives/[roomId]` | MANAGER, SUPERVISOR | Full history: room, `archivedBy`, the whole team (including people removed mid-shift, with `removedAt`), checklist record (who + when for every tick), `undos` (manager corrections with reason, read from the audit log), counts, and the newest 50 messages (`hasMoreMessages`). An ACTIVE room is not an archive: 404. |
| `GET /api/archives/[roomId]/messages?before=&limit=` | MANAGER, SUPERVISOR | Older chat pages (oldest first within the page), for the viewer's "Load earlier messages". |
| `DELETE /api/archives/[roomId]` | MANAGER | Body `{ "confirmFlightNumber": "SA849" }` must equal the flight number (case-insensitive) else 400. ACTIVE room -> 409 ("archive it first"). One atomic update sets `deletedAt` / `deletedBy`; a double click or a second manager gets 404. Audit `ROOM_DELETED`. |
| `GET /api/cron/purge-media` | Vercel Cron (`Authorization: Bearer $CRON_SECRET`) | Removes the voice recordings of rooms deleted 30+ days ago. No cookie auth; a signed-in manager is **not** enough. No `CRON_SECRET` configured -> 503 (never open). |

## What "read-only" means

- Writes to an archived room are refused at the server: messages, voice notes, ticks, undo, edits and assignment give **409** for managers/supervisors and **404** for staff (who cannot see the room at all any more).
- Assigned staff are told live (`room:archived` + a `ROOM_ARCHIVED` notification) and their Pusher connections are cut, so every subscription to the room is re-authorized and refused. Supervisors keep read access, so they are not cut off.
- The browser room page shows "archived and read-only", hides the message box and tick buttons, and (manager/supervisor) links to **Archive record**.
- Voice notes of an archived room still play for managers/supervisors (`/api/media/[messageId]`); staff get 403.

## Delete = soft delete

Rows are kept (audit, support). A deleted room is invisible everywhere because `requireRoomAccess` answers 404 for rooms with `deletedAt`, including the media route. The `(flightNumber, flightDate)` unique index is **partial** and ignores deleted rooms, so the same flight can be created again afterwards (see `docs/DATABASE.md`).

### Media purge cron

`vercel.json` runs `/api/cron/purge-media` daily at 03:00 UTC. For each room with `deletedAt` older than 30 days (`MEDIA_PURGE_AFTER_DAYS`) and no `mediaPurgedAt`, it deletes every voice recording from Cloudinary, then sets `mediaPurgedAt` and writes a `MEDIA_PURGED` audit entry. A room is only marked done when **all** its files were removed (a failure is retried next night; deleting an already-gone file is fine). Limits per run: 25 rooms and 200 recordings, so a run fits a serverless time limit; the response's `remaining` says if more is due. Chat rows stay; only the audio files go.

Set `CRON_SECRET` (any long random string) in Vercel > Settings > Environment Variables; Vercel sends it automatically as the Bearer token.

## Browser

- **Archives** in the top bar (manager, supervisor) -> `/archives`: search, flight-date range, paging, View; Delete (manager only) asks you to type the flight number. The list updates live when a room is archived or deleted.
- `/archives/[roomId]`: read-only viewer: header (flight, route, who/when archived), chat history with voice players, checklist record (green tick, "Completed by Arun · 10:42 AM", pending items shown as "Not completed"), manager corrections, team with add/remove times.
- **Flights** page (manager): an **Archive** button on each active room, **History** on archived rooms. Room page (manager): **Archive room**, with a warning listing how many operations are still pending.

## Migration

The unique-index change needs to be applied once to an existing database: `npm run seed` (it syncs indexes). It is safe to repeat.

## Tests

`npm run test:archives` (dev server running): role matrix (401/403/404), archive atomicity (3 simultaneous clicks = one winner), frozen-room checks (every write refused), list filters and validation, full detail payload, delete guards and soft-delete, re-creating a deleted flight, delete race, purge cron (auth, age cut-off, retry rule), and, with the Pusher keys, live `room:archived` / `room:deleted` delivery and refused re-subscription.
