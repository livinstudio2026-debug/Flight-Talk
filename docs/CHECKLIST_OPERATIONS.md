# Room checklist operations (Phase 9)

Staff tick off operations; every tick records who and when. Code: `src/services/checklistService.js`, `src/lib/validators/checklist.js`, routes under `src/app/api/rooms/[roomId]/checklist/**`, UI in `src/components/rooms/`.

## Endpoints

| Endpoint | Who | Notes |
| --- | --- | --- |
| `GET /api/rooms/[roomId]/checklist` | Anyone with room access | `{ items, summary: { total, done, pending } }`; item = `{ id, label, sortOrder, status, completedBy: { id, name, employeeId } \| null, completedAt }` |
| `POST /api/rooms/[roomId]/checklist/[itemId]/complete` | Assigned staff, supervisors, managers | `{ item, changed }`. ACTIVE rooms only (archived: 409 for managers/supervisors, 404 for staff) |
| `POST /api/rooms/[roomId]/checklist/[itemId]/undo` | Manager only | body `{ reason }` (3-300 chars) -> `{ item }`; 409 if the item is not completed |

## Rules

- **Atomic tick:** one `findOneAndUpdate` that only matches a PENDING item. With simultaneous taps exactly one wins; everyone else gets the winner's record with `changed: false`. The first person stays on record, and only the winner is audited (`CHECKLIST_COMPLETED`).
- **One-way for staff:** only a manager can undo. Undo resets the item to PENDING, clears `completedBy`/`completedAt`, and writes `CHECKLIST_UNDONE` with the reason and who had completed it. After an undo anyone can tick the item again; the audit trail keeps both completions.
- An item can only be changed through the room it belongs to (another room's item id gives 404). Unknown/malformed ids give 404; unknown fields in the undo body give 400.
- Items are independent: no ordering between them.
- Phase 10: right after these DB writes the service publishes `checklist:updated` (see `docs/REALTIME.md`). Only the winner of a tick publishes, so a burst of taps is one live event.

## UI

`/rooms/[roomId]` (opened from **Open** in Flights, or **Open room** on a staff card; updates live since Phase 10): flight header, team, **Refresh**, and the checklist panel: pending items grey ("Tap to mark done"), done items green with "Completed by Arun · 10:42 AM" (hover for the full date), progress `3/8` with a bar, and for managers an **Undo** button that asks for a reason. Archived rooms are read-only. Staff opening a room they are not assigned to get a 404 page.
