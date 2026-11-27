# Flight rooms (Phase 6)

One room = one turnaround, unique on `(flightNumber, flightDate)`.
Code: `src/services/roomService.js`, schemas in `src/lib/validators/room.js`, routes in `src/app/api/rooms/**`.

## Endpoints

| Endpoint                    | Who                     | Notes                                                                                                       |
| --------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /api/rooms`           | Manager, Supervisor     | `{ flightNumber, flightDate, origin?, destination?, scheduledDeparture }` -> `201 { room, checklistItems }` |
| `GET /api/rooms`            | Everyone (scoped)       | `?status=ACTIVE\|ARCHIVED&date=YYYY-MM-DD&search=&page=&limit=` -> `{ rooms, pagination }`                  |
| `GET /api/rooms/[roomId]`   | Per `requireRoomAccess` | `{ room, membership, members, checklist: { total, done, pending } }`                                        |
| `PATCH /api/rooms/[roomId]` | Manager, Supervisor     | any of `flightNumber, flightDate, origin, destination, scheduledDeparture`; ACTIVE rooms only               |

- **Scoping:** managers and supervisors list every non-deleted room. Staff list only ACTIVE rooms they are currently assigned to (an `ARCHIVED` filter returns nothing for them). List rows include checklist progress (`done`/`total`) and staff count, computed with two aggregations (no per-room queries).
- **Creation is atomic:** the room and its checklist copy are written in one Mongoose transaction (needs a replica set: Atlas has one). A duplicate rolls everything back, so no orphan items.
- **Snapshot rule:** items are copied from the _active_ templates at creation. Later template edits never change existing rooms.
- **Validation:** flight number 2-8 letters/digits (upper-cased), real calendar date, airport codes 3-4 letters (optional, must differ), departure as an ISO-8601 instant with offset (the UI converts local time to UTC). Unknown fields (`status`, `createdBy`, `deletedAt`, ...) are rejected with 400.
- **Errors:** 400 validation, 401, 403 (staff create/edit), 404 (unknown, deleted, or not yours), 409 duplicate flight + date (message names the flight and date) or archived room.
- **Audit:** `ROOM_CREATED` (with checklist size), `ROOM_UPDATED` (`metadata.changes` from/to). No-op edits are not audited.

## UI

`/flights` (manager and supervisor; **Flights** in the top bar): searchable/filterable table (status, date), progress bar, staff count, create and edit dialogs. Staff land on `/my-flights` (room cards, Phase 7); the room page arrives with Phase 11. Managers get an **Assign staff** link per active row (see `docs/ALLOCATION.md`).
