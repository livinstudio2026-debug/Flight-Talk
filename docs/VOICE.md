# Voice notes (Phase 12)

Record and send voice messages inside a flight room (FR-7). Voice notes are rows in the same `messages` collection as text (`type: VOICE`), so they share the feed, unread counters, Pusher events, pagination and access rules.

## Storage

Audio is stored in Cloudinary as a **private (authenticated) asset**: `resource_type: video` (Cloudinary's category for audio), `type: authenticated`, public id `flight-talk/voice/<random uuid>`. The database keeps only `audioPublicId` and `audioDuration`. No URL is ever stored or sent to the browser in a message.

## API

| Route | Who | What |
|---|---|---|
| `POST /api/rooms/[roomId]/messages/voice` | room access, ACTIVE room | `multipart/form-data`: `audio` (file, required), `clientId` (optional, same retry-safety as text), `duration` (optional, seconds, fallback only). 201 when saved, 200 + `created:false` for a retried `clientId`. |
| `GET /api/media/[messageId]` | room access (reads archives for managers/supervisors) | 302 redirect to a short-lived-by-design signed Cloudinary URL (`Cache-Control: private, no-store`). |

### Upload checks (in this order)

1. Same-origin, signed-in, room access, room ACTIVE (`withAuth`): staff outside the room get 404, archived rooms 409 (manager/supervisor) or 404 (staff).
2. `Content-Length` over 2 MB + 64 KB -> 413 before the body is read. Must be `multipart/form-data` (415).
3. File present and not empty (400); size at most 2 MB (413).
4. MIME type must be webm, ogg, mp3 or m4a/mp4 (415; codec parameters such as `;codecs=opus` are ignored).
5. The first bytes of the file must really be a webm / ogg / mp3 / mp4 container (415). The browser-declared MIME is never trusted alone.
6. Idempotency by `clientId`, then Cloudinary configured (503 with a clear message if not), then rate limit: **10 voice notes per minute per person per room** (429 + `Retry-After`).
7. Upload to Cloudinary. The duration is read from Cloudinary's response. Above 60 s (+2 s tolerance) the asset is deleted and the request is rejected (400).
8. Save the message, then trigger `message:new`. If the save fails, the uploaded asset is deleted so nothing is orphaned.

The `duration` the browser sends is only used when Cloudinary reports none (some browsers write webm files without a length). The 2 MB cap bounds how long such a file can be.

## Playback and access

`/api/media/[messageId]` looks up the message, runs `requireRoomAccess` for its room (the same function as every other room route, Pusher auth included), then redirects to a signed URL. Unknown or non-voice message ids give 404; a signed-in user without access to the room gets **403**. Removing someone from a room blocks the media route on their next request.

Delivery is transcoded to **mp3** by Cloudinary (`format: mp3` on the signed URL) so every browser can play every recording, including a webm recorded in Chrome played on an iPhone. The first play of a note triggers the transcode (a short delay), later plays are cached by Cloudinary. Cloudinary supports HTTP Range, so Safari can play and seek.

**Decision from the build guide:** signed Cloudinary URLs do not expire unless your plan supports token-based authentication. Someone who was given a URL could keep using it. The URL is only handed to people who passed the room check, is never stored and is not cacheable. If URL expiry becomes a requirement, change `GET /api/media/[messageId]` to stream the asset through the server instead of redirecting (forward the `Range` header and answer 206).

## Browser

- `hooks/useVoiceRecorder.js`: `MediaRecorder`. Picks the first supported type from webm/opus, ogg/opus, mp4 (Safari), 32 kbps. States: idle, requesting, recording, preview. Live timer, auto-stop at 60 s, cancel, preview before sending. The microphone is released on stop, cancel and when leaving the page. Permission denied, no microphone, microphone in use and "not secure context" each show their own message.
- `components/chat/VoiceRecorder.js`: mic button next to Send; recording bar (red dot, time / 1:00, Cancel, Stop); preview bar (native player, Discard, Send).
- `components/chat/VoicePlayer.js`: play/pause, progress bar (seekable), duration. Audio is only requested when you press play, and starting one note pauses any other. The length shown comes from the message, not from the audio element (webm files recorded by browsers often report an infinite length).
- Sending is optimistic like text: "Sending…" first, **Not sent · Retry · Discard** on failure. Retry re-sends the same recording with the same `clientId`, so it is never saved twice.
- Archived rooms: the input bar (including the mic) is replaced by the read-only note.
- Microphone access needs `https` or `http://localhost`. A phone opening `http://192.168.x.x:3000` cannot record; use the deployed https URL or a tunnel for phone tests. `Permissions-Policy` already allows `microphone=(self)`.

## Tests

`npm run test:voice` (dev server running). Always runs: file-type sniffing, access matrix, validation (empty, wrong type, fake audio, over 2 MB, bad `clientId`, wrong content type), media route 401/404. With the Cloudinary keys it also uploads real audio: 201 + duration + no leaked URL or public id, retry safety, history shows the note, 65-second recording rejected even when the client lies about the length, signed redirect plays while the unsigned URL is refused, 403 for unassigned and removed staff, rate limit. Cleans up its rooms, messages and Cloudinary assets.
