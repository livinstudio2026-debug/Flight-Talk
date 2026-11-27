# Dashboards, live monitoring and notifications (Phase 13)

FR-11: managers and supervisors watch every active flight in real time; staff see their own flights and notifications.

## API

| Route | Who | What |
|---|---|---|
| `GET /api/monitoring/active` | MANAGER, SUPERVISOR | Every ACTIVE, non-deleted room, ordered by departure, in **one aggregation** (`flightRooms` with `$lookup` into `roomChecklistItems`, plus one `users` query for names). Per room: `room`, `checklist {total, done, pending}`, `pendingLabels` (names of pending operations in checklist order), `lastUpdate`, `minutesToDeparture`, `delayed`. Also returns `delayRule`. |
| `GET /api/dashboard/summary?date=YYYY-MM-DD` | MANAGER, SUPERVISOR | `flightsToday`, `active`, `archived`, `pendingOperations`, `delayed`. `date` is the operating day; the browser sends its local date, the default is the server's UTC date. Bad date -> 400. |
| `GET /api/notifications?limit=&unread=` | any signed-in user | Your own notifications, newest first (limit 1-50, default 20) and your total `unread` count. |
| `POST /api/notifications/read` | any signed-in user | Body `{ ids? }`. Marks your own notifications read (all of them when `ids` is omitted). Other people's ids are ignored. Returns `{ unread }`. |

Staff get 403 on the two monitoring routes. The staff dashboard uses `GET /api/rooms` (assigned active rooms with checklist progress) plus the notifications routes.

### Card numbers

- **Flights today**: non-deleted rooms whose `flightDate` is the given date (any status).
- **Active flights**: all ACTIVE rooms (any date, so a flight past midnight stays on the board).
- **Archived today**: ARCHIVED rooms with that `flightDate`.
- **Pending operations**: pending checklist items across all active rooms.
- **Delay risk**: active rooms flagged by the rule below.

### Delay rule

A room is flagged when it still has pending operations **and** departure is within **60 minutes** (or already past) **and** fewer than **75 %** of its operations are done. Rooms without checklist items are never flagged. The two numbers are `MONITOR_DELAY` in `src/models/constants.js`. The rule lives in `src/lib/monitor.js`, shared by the server (flag in the API) and the browser (re-evaluated every 30 s so a card turns red without any event).

### Last update

The most recently changed checklist item of the room: `completed` (with who) or `reset` (a manager undo; the item does not store who undid it). A room whose items were never touched has `lastUpdate: null`.

## Live updates

No new server events for the board: it listens to what Phases 9-10 already publish on `private-monitor`.

- `checklist:updated`: the card is patched at once (counts, pending names, last update, delay flag). Events can arrive out of order, so an older event never overwrites newer counts, and the board also refetches ~1.5 s after the last event (one burst = one refetch) to heal any drift.
- `room:created`, `room:updated`: debounced refetch. `room:archived`: the card disappears.
- Reconnect: refetch.

Notifications use the new event `notification:new` on `private-user-{userId}` (only that user can subscribe). The payload is the notification (type, room id, flight number/date, who did it), never a user id.

## Notifications

Stored in `notifications` (Phase 2). Created by `services/notificationService.js`, which saves first and then publishes; a failure is logged and never breaks the action that caused it.

| Type | Created when | Text |
|---|---|---|
| `ROOM_ASSIGNED` | a manager assigns the user to a room | You were added to flight SA849 (date) by Name. Opens the room. |
| `ROOM_REMOVED` | a manager removes the user | You were removed from flight SA849 (date) by Name. |

## Browser

- `/dashboard` (manager/supervisor): `components/monitor/MonitorBoard.js` + `hooks/useMonitorBoard.js`. Delayed cards first, then by departure.
- `components/notifications/`: `NotificationsProvider` (one fetch + one subscription for the whole app), `NotificationBell` (top bar, red unread badge, dropdown, Mark all read, closes on outside click/Esc), `NotificationList`.
- `/my-flights` (staff): flight cards with progress, a "N active flights · M pending operations" line, and Recent notifications.
- The top bar has a **Dashboard** link for managers and supervisors.

## Tests

`npm run test:dashboard` (dev server running). Always: delay rule edge cases, role access, date validation, summary deltas (archived counts, soft-deleted does not), board numbers per room (pending names, last update, boundary 75 %, overdue), ordering, manager undo shows as a reset, notifications API (newest first, filters, limits, cannot mark someone else's, ROOM_ASSIGNED and ROOM_REMOVED). With the Pusher keys: staff cannot subscribe to `private-monitor`, assignment reaches the user's channel, and a staff tick reaches the monitor channel with counts, item and actor.
