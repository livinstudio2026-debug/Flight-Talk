# Manual and end-to-end checks, feature by feature

Each section lists the end-to-end script (needs `npm run dev` in another terminal) and a click-through. Automated unit/database tests are in [TESTING.md](TESTING.md).

Seeded demo accounts: see the README. Use a development database only.

## authentication (Phase 3)

Automated (two terminals):

```bash
npm run dev          # terminal 1
npm run test:auth    # terminal 2 -> prints a checklist, ends with "ALL PASSED"
```

Manual: open http://localhost:3000, sign in as `EMP001` (manager -> `/dashboard`) and as `EMP101` (staff -> `/my-flights`), then try a wrong password, **Sign out**, and visiting `/dashboard` while signed out.

## RBAC (Phase 4)

```bash
npm run dev          # terminal 1
npm run test:rbac    # terminal 2 -> ends with "ALL PASSED"
npm run test:auth    # still passes
```

Manual: sign in as manager `EMP001`: the dashboard shows a **Manager tools** card. Sign in as supervisor `EMP002`: that card is hidden. Staff `EMP101` cannot open `/dashboard` (sent to `/my-flights`) and managers cannot open `/my-flights`.

## staff management (Phase 5)

```bash
npm run dev           # terminal 1
npm run test:users    # terminal 2 -> ends with "ALL PASSED"
npm run test:auth     # still passes
npm run test:rbac     # still passes
```

Manual: sign in as manager `EMP001` -> **Staff** in the top bar -> **Add staff**, copy the one-time password, sign out and sign in as the new user (forced to change password), then deactivate them from the manager's session and watch their next request fail.

## flight rooms (Phase 6)

```bash
npm run dev           # terminal 1
npm run test:rooms    # terminal 2 -> ends with "ALL PASSED"
npm run test:users && npm run test:auth && npm run test:rbac   # all still pass
```

Manual: sign in as manager `EMP001` -> **Flights** -> **Create flight room** (e.g. `SA850`, today, any departure). The row shows `0/8 done`. Create the same flight and date again to see the duplicate message. Sign in as supervisor `EMP002`: can create and edit, but has no **Staff** link. Staff `EMP101` has no access to `/flights`.

## staff allocation (Phase 7)

```bash
npm run dev               # terminal 1
npm run test:allocation   # terminal 2 -> ends with "ALL PASSED"
npm run test:rooms && npm run test:users && npm run test:auth && npm run test:rbac   # all still pass
```

Manual: sign in as manager `EMP001` -> **Allocation** (or **Assign staff** on a row in Flights) -> pick a flight, tick people, **Assign selected**. Sign in as the assigned staff (e.g. `EMP101`): **My flights** shows the room. Back as manager, **Remove** them; the staff member's next **Refresh** shows the room gone. Supervisor `EMP002` and staff have no Allocation page.

## checklist templates (Phase 8)

```bash
npm run dev               # terminal 1
npm run test:templates    # terminal 2 -> ends with "ALL PASSED"
npm run test:allocation && npm run test:rooms && npm run test:users && npm run test:auth && npm run test:rbac   # all still pass
```

The test reorders and briefly disables your real items, then restores them (order and active state). If you stop it with Ctrl+C it restores them first.

Manual: sign in as manager `EMP001` -> **Checklist**. Add an item, drag items (or use the arrows) to reorder, edit one, disable one (it moves to **Disabled**) and enable it again. Then **Flights** -> **Create flight room**: the new room shows the new item count. An older room (e.g. `SA849`) keeps its original items. Supervisor `EMP002` and staff have no Checklist page.

## checklist operations (Phase 9)

```bash
npm run dev               # terminal 1
npm run test:checklist    # terminal 2 -> ends with "ALL PASSED"
npm run test:templates && npm run test:allocation && npm run test:rooms && npm run test:users && npm run test:auth && npm run test:rbac   # all still pass
```

Manual: sign in as staff `EMP101` -> **My flights** -> **Open room** on `SA849`. Tap an item: it turns green with "Completed by Arun · time" and the counter goes up. In a second browser (private window) sign in as manager `EMP001` -> **Flights** -> **Open** on `SA849` -> **Refresh**: the same green item shows. Click **Undo**, enter a reason, and the item is grey again. Staff `EMP103` is assigned too; to check the 404, sign in as a staff member who is not in the room and open its `/rooms/<id>` link.

Docs: [`docs/CHECKLIST_OPERATIONS.md`](docs/CHECKLIST_OPERATIONS.md), [`docs/CHECKLIST_TEMPLATES.md`](docs/CHECKLIST_TEMPLATES.md), [`docs/ALLOCATION.md`](docs/ALLOCATION.md), [`docs/ROOMS.md`](docs/ROOMS.md), [`docs/USERS.md`](docs/USERS.md), [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/AUTH.md`](docs/AUTH.md), [`docs/RBAC.md`](docs/RBAC.md).

## the real-time layer (Phase 10)

Needs the six Pusher variables in `.env.local` (see `docs/REALTIME.md`) and `npm install` (adds `pusher` and `pusher-js`).

```bash
npm run dev               # terminal 1
npm run test:realtime     # terminal 2 -> ends with "ALL PASSED"
npm run test:checklist && npm run test:allocation && npm run test:rooms && npm run test:users && npm run test:auth && npm run test:rbac   # all still pass
```

Manual (two browsers, or one normal and one private window): the header shows a green **Live** pill. Browser A: staff `EMP101` on `/rooms/<SA849 id>`. Browser B: manager `EMP001` opens the same room. Tick an item in B: it turns green in A within a second, with no Refresh. Then in B (Allocation) remove Arun from SA849: A shows "You were removed from this flight room." See `docs/REALTIME.md`.

## text chat (Phase 11)

```bash
npm run dev            # terminal 1 (with the Pusher keys in .env.local)
npm run test:chat      # terminal 2 -> ends with "ALL PASSED"
npm run test:checklist # still passes
npm run test:realtime  # still passes
```

Manual (two browsers, or one normal + one private window):

1. Sign in as Arun `EMP101` in one and Bala `EMP102` in the other. Open the same room from **My flights** (assign both to a room first as manager `EMP001`, or use the seeded `SA849` room).
2. Type in one and press Enter: it appears on both screens at once with the sender's name above and the time below. Your own messages sit on the right.
3. Scroll up in Bala's window, send from Arun: Bala sees a **"1 new message ↓"** button instead of being pulled down.
4. Open a different room as Arun, then message from Bala in the first room: Arun's sidebar shows an unread badge that clears when he opens that room.
5. Switch the network to **Offline** in the browser dev tools and send a message: it shows **Offline – will send when you have signal** and an amber banner. Switch back to **Online**: it is sent by itself, in order, exactly once. (Refresh the page while offline: queued text is still there.) A message the server *rejects* (for example, a room archived meanwhile) shows **Not sent · Retry · Discard** instead.

See `docs/CHAT.md` for the details.

## voice notes (Phase 12)

Needs the three Cloudinary variables in `.env.local` (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`; Cloudinary dashboard > Settings > API Keys) and `npm install` (adds `cloudinary`). Restart `npm run dev` after editing `.env.local`.

```bash
npm install
npm run dev            # terminal 1
npm run test:voice     # terminal 2 -> ends with "ALL PASSED"
npm run test:chat      # still passes
```

Without the Cloudinary keys `test:voice` still runs the validation and access checks and ends with "ALL PASSED"; the upload and playback section is skipped.

Manual (two browsers, or one normal + one private window; microphone needs `http://localhost` or https):

1. Arun `EMP101` and Bala `EMP102` open the same room (seeded `SA849`).
2. Arun taps the mic, allows the microphone, speaks, taps **Stop**, listens to the preview, taps **Send**. It appears at once as "Sending…", then turns normal.
3. Bala's window shows the voice note live with Arun's name above and the time below. Press play: it plays; press play on another voice note: the first one stops.
4. Record again and tap **Cancel**: nothing is sent. Block the microphone in the browser site settings and tap the mic: a clear message appears.
5. Record and leave it running: it stops by itself at 1:00 and goes to the preview.
6. Sign in as `EMP103` (not in the room) and open `/api/media/<message id>` (id from the network tab): 403.

See `docs/VOICE.md` for the details.

## dashboards and live monitoring (Phase 13)

```bash
npm run dev               # terminal 1 (with the Pusher keys in .env.local)
npm run test:dashboard    # terminal 2 -> ends with "ALL PASSED"
npm run test:chat && npm run test:voice && npm run test:realtime && npm run test:allocation   # all still pass
```

Manual (two browsers, or one normal + one private window):

1. Manager `EMP001` signs in and lands on **Dashboard**: five cards (flights today, active flights, archived today, pending operations, delay risk) and one card per active flight with a progress bar, the pending operation names and the last update.
2. Staff `EMP101` opens `SA849` (from **My flights**) and ticks an item. Within a second the manager's card moves forward and its last-update line reads "<item> done by Arun · time". No refresh.
3. Manager **Flights** -> **Create flight room** with a departure 30 minutes from now (a new room has 0 operations done): its card turns red with **Delay risk** and moves to the top. Tick 6 of 8 operations: the red clears (75% reached). Departure in the past with fewer than 75% done: "Overdue by N min", red.
4. Manager **Allocation**: assign Arun to a room. Arun's bell in the top bar gets a red badge at once; open it, click the item to go to the room (it is marked read). **Mark all read** clears the badge. Remove Arun from the room: a "You were removed..." notification arrives.
5. Staff `EMP101` **My flights** shows the pending-operations line and **Recent notifications**. Staff cannot open `/dashboard` (sent back to My flights) and get 403 from `/api/monitoring/active`.

See `docs/DASHBOARD.md` for the details.

## archive and flight history (Phase 14)

```bash
npm run seed                # once: also swaps the unique index
npm run dev                 # terminal 1 (Pusher keys + CRON_SECRET in .env.local for the full run)
npm run test:archives       # terminal 2 -> ends with "ALL PASSED"
npm run test:dashboard && npm run test:chat && npm run test:checklist   # all still pass
```

Manual (two browsers, or one normal + one private window):

1. Manager `EMP001` creates a flight (e.g. `ZT900`), assigns Arun `EMP101`. Arun opens it, sends a message, ticks two items. The manager resets one (with a reason).
2. Manager opens the room and presses **Archive room** (or **Archive** on the Flights list). The dialog warns about the pending operations. Confirm.
3. Arun's screen switches to "You no longer have access to this flight room" at once, his bell shows "Flight ZT900 was archived...", and the room is gone from My flights. `/rooms/<id>` is 404 for him.
4. Manager and supervisor `EMP002`: **Archives** in the top bar lists ZT900 (who archived it, 1/8 done, messages). Search `ZT9`, filter by date. **View**: chat history, the checklist record with names and times, the manager correction with its reason, the team. No message box, no tick buttons.
5. Supervisor has no Delete button. Manager: **Delete**, the button stays off until `ZT900` is typed. After deleting, the archive is gone from the list (and from another open manager's list without a refresh).
6. Manager creates `ZT900` for the same date again: it works.
7. Purge cron (needs `CRON_SECRET`): `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/purge-media` returns JSON; without the header it is 401.

See `docs/ARCHIVES.md` for the details.

## Chat extras: photos and @tags

- **Photos** (images only): the picture button next to the mic. The browser shrinks the photo (max 1600 px, JPEG, location data removed), shows a preview, and sends it on "Send photo". The server accepts JPEG/PNG/WebP up to 4 MB, checks the file's real format, stores it privately in Cloudinary (`flight-talk/images/`), and serves it only through `GET /api/media/[messageId]` (`?size=thumb` for the small version) after a room-access check. Photos are removed from Cloudinary by the same purge cron as voice notes.
- **@tags**: type `@` in the message box to pick a room member. Only current, active members of that room can be tagged (the server re-checks). Tagged people get a bell notification and see the message with their name highlighted. Managers are not room members, so they cannot be tagged.
- API: `POST /api/rooms/[roomId]/messages/image` (multipart, field `image`); `POST /api/rooms/[roomId]/messages` accepts an optional `mentions: [userId]`.
- No migration needed: old messages simply have no tags or photos.

### Replies

- Press **Reply** under any message (text, voice or photo). A bar above the box shows who you are answering; send as usual (text, voice note or photo) and the new message shows a quote of the original. Esc or ✕ cancels.
- Clicking a quote scrolls to the original if it is loaded (older messages that are not loaded yet do not jump).
- The server keeps a short copy of the quoted message (sender, type, first 120 characters), and only accepts a reply to a message in the same room. `replyTo` is an optional message id on `POST /api/rooms/[roomId]/messages` and a form field on `.../messages/voice` and `.../messages/image`.
- Replies also show (read-only) in the archive viewer. No migration needed.

## Account lockout and manager unlock (poor-signal and safety fixes)

1. Open a private window and type a wrong password for `EMP102` five times: the sixth try (even with the right password) says the account is temporarily locked. That lock applies to **this IP only**.
2. In your normal window (or from another network) sign in as Bala `EMP102` with the correct password: it works. Typing wrong passwords for someone else's employee ID cannot lock them out.
3. Manager `EMP001` -> **Staff**: Bala shows **Locked** with an **Unlock** button. Click it, confirm: the private window can sign in again at once. The audit log has `ACCOUNT_LOCKED` and `ACCOUNT_UNLOCKED` entries.
