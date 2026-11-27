# Staff allocation (Phase 7)

Who may see and work in a room. Code: `src/services/allocationService.js`, schemas in `src/lib/validators/member.js`, routes under `src/app/api/rooms/[roomId]/{members,assignable}`.

## Endpoints (manager only)

| Endpoint | Notes |
| --- | --- |
| `POST /api/rooms/[roomId]/members` | `{ userIds: [...] }` (1-50) -> `201 { assigned, alreadyAssigned }` (`200` if nobody new). ACTIVE rooms only (archived -> 409) |
| `GET /api/rooms/[roomId]/members` | `{ members: [{ userId, name, employeeId, role, department, isActive, assignedAt, assignedBy }] }`; works for archived rooms too |
| `DELETE /api/rooms/[roomId]/members/[userId]` | Soft removal (`removedAt`), 404 if not currently assigned, ACTIVE rooms only |
| `GET /api/rooms/[roomId]/assignable?search=&limit=` | Active staff/supervisors not currently in the room (feeds the picker) |

## Rules

- Only **active STAFF or SUPERVISOR** users can be assigned. If any id in a request is unknown, deactivated or a manager, the whole request fails with 400 and nobody is assigned.
- Repeated ids are counted once. Someone already in the room is reported in `alreadyAssigned` (no new notification or audit entry).
- **Re-assigning** a removed person revives the same `roomMembers` row (clears `removedAt`, new `assignedAt`/`assignedBy`), because of the unique `(roomId, userId)` index.
- **Removal is immediate**: every request re-checks membership, so the removed user gets 404 on the next call. Real-time disconnect arrives with Phase 10.
- Added members see the full room history (nothing is filtered by `assignedAt`).
- Each assignment writes a `ROOM_ASSIGNED` notification (payload: room id, flight number/date, route, departure, who assigned) and a `MEMBER_ASSIGNED` audit entry (`metadata.reassigned` tells new from revived). Each removal writes `MEMBER_REMOVED`.
- Staff and supervisors get 403 on all four endpoints.

## UI

- `/allocation` (manager; **Allocation** in the top bar, or **Assign staff** on a row in Flights): pick an active flight, search and tick people, **Assign selected**; the right side lists current members with **Remove** (confirmation dialog).
- `/my-flights` (staff): cards for the active rooms they are assigned to, with route, departure and checklist progress. The room page itself comes with Phase 11.
