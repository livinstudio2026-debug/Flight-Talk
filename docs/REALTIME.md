# Real-time layer (Phase 10)

Instant updates through Pusher Channels. Code: `src/lib/pusher/*`, `src/services/realtimeService.js`,
`src/app/api/pusher/*`, `src/components/realtime/*`, `src/hooks/usePusherChannel.js`.

## Ground rules

- **The server publishes, never the browser.** "Enable client events" must stay OFF in the Pusher dashboard.
- **Events are sent after the database write succeeded.** A failed publish is logged and the request still succeeds (`publish()` never throws). Everything is awaited because serverless functions can be frozen once the response is sent.
- **Every channel is private.** Pusher asks `POST /api/pusher/auth` before each subscription, and that route reuses `requireRoomAccess`, so a channel is never more open than the REST API.
- **Events are hints, the database is the truth.** Events may be lost, duplicated or reordered, so the browser refetches whenever a subscription (re)starts, and ignores a checklist event older than what it already shows (`updatedAt`).

## Channels

| Channel | Who may subscribe |
| --- | --- |
| `private-room-{roomId}` | Staff with an active assignment to an ACTIVE room; managers and supervisors for any room |
| `private-monitor` | Managers and supervisors |
| `private-user-{userId}` | That user only (nobody else, not even a manager) |

Anything else (presence channels, unknown names, malformed ids) is refused with 403.

## Events

| Event | Sent to | Payload (small, display-ready) |
| --- | --- | --- |
| `checklist:updated` | room + monitor | `{ roomId, flightNumber, kind: 'completed'\|'undone', item, summary: {total, done, pending}, actor: {id, name}, at }` |
| `member:added` | room + that user + monitor | `{ roomId, flightNumber, flightDate, member, reassigned }` |
| `member:removed` | room + that user + monitor | `{ roomId, flightNumber, userId }` |
| `room:created` | monitor | `{ room }` |
| `room:updated` | room + monitor | `{ room }` |
| `room:archived` | room + monitor + assigned STAFF user channels | `{ roomId, flightNumber }`. Sent by `POST /api/rooms/[id]/archive`; the staff's connections are then cut so they lose the room (Phase 14, see `docs/ARCHIVES.md`) |
| `room:deleted` | monitor | `{ roomId, flightNumber }`. An archive was deleted; open archive lists/viewers drop it (Phase 14) |
| `message:new` | room + monitor + each assigned member's user channel (except the sender) | `{ roomId, flightNumber, message: {id, roomId, type, body, clientId, sender: {id, name, employeeId, role}, createdAt} }` (Phase 11, see `docs/CHAT.md`) |

A burst of simultaneous taps on one item produces **one** `checklist:updated`: only the winner of the atomic update publishes.

## Cutting people off

`terminateUserConnections(userId)` closes a user's open connections. Their browser reconnects and every subscription is authorized again, so whatever they may no longer see is refused. It is called when a member is removed from a room, an account is deactivated, a password is reset by a manager, or a role changes. It only reaches connections that signed in through `POST /api/pusher/user-auth`, which the app does automatically. If it is ever unavailable, access is still safe: the auth route refuses on the next subscribe, and every REST call re-checks membership.

## Browser

- **One connection per tab** (`RealtimeProvider`), shared by every page. A free Sandbox app allows 100 concurrent connections.
- Auth requests go through `apiFetch`, so an expired 15-minute access token is refreshed silently on reconnect.
- `usePusherChannel(channel, { handlers, onSync, onDenied })` subscribes while mounted (reference-counted). `onSync` runs on the first subscription and after every reconnect: that is where the page refetches what it missed.
- The header pill shows **Live / Connecting… / Reconnecting… / Offline / Live off** (no keys configured: everything still works with manual **Refresh**).
- Pages: the room page updates ticks, team and archive state; **My flights** reacts to being added or removed; **Flights** keeps progress bars current. A staff member who loses a room while looking at it sees a message instead of a broken page.

## Configuration

`.env.local` (restart `npm run dev` after editing):

```
PUSHER_APP_ID=...
PUSHER_SECRET=...
PUSHER_KEY=...
PUSHER_CLUSTER=ap2
NEXT_PUBLIC_PUSHER_KEY=...        # same value as PUSHER_KEY
NEXT_PUBLIC_PUSHER_CLUSTER=ap2    # same value as PUSHER_CLUSTER
```

Never put the secret in a `NEXT_PUBLIC_` variable. Free Sandbox plan: 100 concurrent connections, 200,000 messages per day.

## Tests

`npm run test:realtime` (dev server running): channel authorization matrix over REST, then real WebSocket connections that check events arrive, reach only the right people, and stop reaching removed staff.
