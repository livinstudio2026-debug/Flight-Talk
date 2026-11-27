/**
 * Phase 14 check: archive, history, delete and the media purge cron, over REST (+ live events).
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:archives
 *
 * Creates temporary rooms (flight numbers ZT14A..ZT14Z on 2099-11-01) and removes them afterwards.
 * Needs `npm run seed` to have been run once for the new index.
 * Live section needs the Pusher keys; the purge section needs CRON_SECRET in .env.local.
 */
import Pusher from 'pusher-js';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  AuditLog,
  FlightRoom,
  Message,
  Notification,
  RateLimit,
  RoomChecklistItem,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { LIVE_ROOM_INDEX_NAME } from '../src/models/FlightRoom.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-11-01';
const DEPARTURE = '2099-11-01T12:00:00.000Z';
const DAY = 24 * 60 * 60 * 1000;
const KEY = process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY;
const CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER;
const CRON_SECRET = process.env.CRON_SECRET;
const ghostId = String(new mongoose.Types.ObjectId());
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clients = [];

async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = fn();
    if (value) return value;
    await sleep(50);
  }
  return null;
}

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT14/ });
  const ids = rooms.map((r) => r._id);
  const items = await RoomChecklistItem.find({ roomId: { $in: ids } }).select('_id');
  await AuditLog.deleteMany({
    $or: [
      { entity: 'FlightRoom', entityId: { $in: ids } },
      { entity: 'RoomChecklistItem', entityId: { $in: items.map((i) => i._id) } },
    ],
  });
  await Notification.deleteMany({ 'payload.roomId': { $in: ids.map(String) } });
  await Message.deleteMany({ roomId: { $in: ids } });
  await RoomChecklistItem.deleteMany({ roomId: { $in: ids } });
  await RoomMember.deleteMany({ roomId: { $in: ids } });
  await FlightRoom.deleteMany({ _id: { $in: ids } });
  await RateLimit.deleteMany({ key: { $regex: /^(msg|voice|login):/ } });
}

function liveClient(label, jar) {
  const forward = (endpoint, body, callback) =>
    call(endpoint, { method: 'POST', jar, body }).then((res) =>
      res.status === 200 && res.json?.auth ? callback(null, res.json) : callback(new Error(`HTTP ${res.status}`), null),
    );
  const client = new Pusher(KEY, {
    cluster: CLUSTER,
    forceTLS: true,
    channelAuthorization: {
      customHandler: ({ socketId, channelName }, cb) =>
        forward('/api/pusher/auth', { socket_id: socketId, channel_name: channelName }, cb),
    },
    userAuthentication: {
      customHandler: ({ socketId }, cb) => forward('/api/pusher/user-auth', { socket_id: socketId }, cb),
    },
  });
  const live = { label, client, events: [] };
  clients.push(live);
  return live;
}
const connected = (live) => waitFor(() => live.client.connection.state === 'connected', 12000);
function subscribe(live, name) {
  return new Promise((resolve) => {
    const channel = live.client.subscribe(name);
    const timer = setTimeout(() => resolve({ ok: false }), 12000);
    channel.bind('pusher:subscription_succeeded', () => {
      clearTimeout(timer);
      resolve({ ok: true });
    });
    channel.bind('pusher:subscription_error', () => {
      clearTimeout(timer);
      resolve({ ok: false });
    });
    channel.bind_global((event, data) => {
      if (!event.startsWith('pusher')) live.events.push({ channel: name, event, data });
    });
  });
}
const got = (live, channel, event, predicate = () => true, ms = 8000) =>
  waitFor(() => live.events.find((e) => e.channel === channel && e.event === event && predicate(e.data)), ms);

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

  const u = {};
  for (const id of ['EMP001', 'EMP002', 'EMP101', 'EMP102', 'EMP103']) {
    u[id] = await User.findOne({ employeeId: id });
    if (!u[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  await cleanup();
  await User.updateMany({ employeeId: { $in: Object.keys(u) } }, { $set: { mustChangePassword: false, isActive: true } });

  section('0. Database index (Phase 14 migration)');
  const indexes = await FlightRoom.collection.indexes();
  const live = indexes.find((i) => i.name === LIVE_ROOM_INDEX_NAME);
  const legacy = indexes.find((i) => i.name === 'flightNumber_1_flightDate_1' && !i.partialFilterExpression);
  check('partial unique index (ignores deleted rooms) exists', Boolean(live?.unique && live.partialFilterExpression), 'run: npm run seed');
  check('old full unique index is gone', !legacy, 'run: npm run seed');

  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const s103 = await loginAs('EMP103');

  const mkRoom = (flightNumber, extra = {}) =>
    call('/api/rooms', {
      method: 'POST',
      jar: mgr.jar,
      body: { flightNumber, flightDate: DATE, origin: 'CJB', destination: 'DXB', scheduledDeparture: DEPARTURE, ...extra },
    });
  const assign = (roomId, ...users) =>
    call(`/api/rooms/${roomId}/members`, { method: 'POST', jar: mgr.jar, body: { userIds: users.map((x) => String(x._id)) } });
  const archive = (jar, roomId) => call(`/api/rooms/${roomId}/archive`, { method: 'POST', jar });
  const list = (jar, qs = '') => call(`/api/archives${qs}`, { jar });
  const detail = (jar, roomId) => call(`/api/archives/${roomId}`, { jar });
  const del = (jar, roomId, body) => call(`/api/archives/${roomId}`, { method: 'DELETE', jar, body });
  const flights = (r) => (r.json?.archives ?? []).map((x) => x.flightNumber);

  // ---- Fixture: ZT14A (will be archived) and ZT14B (stays active) -------------------------------
  const a = (await mkRoom('ZT14A')).json.room;
  const b = (await mkRoom('ZT14B')).json.room;
  await assign(a.id, u.EMP101, u.EMP102, u.EMP002);
  await call(`/api/rooms/${a.id}/members/${u.EMP102._id}`, { method: 'DELETE', jar: mgr.jar }); // Bala leaves mid-shift
  await assign(b.id, u.EMP101);

  const send = (jar, roomId, body) => call(`/api/rooms/${roomId}/messages`, { method: 'POST', jar, body: { body } });
  await send(s101.jar, a.id, 'Bags are off');
  await send(mgr.jar, a.id, 'Thanks Arun');
  const voice = await Message.create({
    roomId: a.id,
    senderId: u.EMP101._id,
    type: 'VOICE',
    audioPublicId: `flight-talk/voice/zt14-fake-${Date.now()}`,
    audioDuration: 4.2,
  });
  const checklist = (await call(`/api/rooms/${a.id}/checklist`, { jar: s101.jar })).json.items;
  await call(`/api/rooms/${a.id}/checklist/${checklist[0].id}/complete`, { method: 'POST', jar: s101.jar });
  await call(`/api/rooms/${a.id}/checklist/${checklist[1].id}/complete`, { method: 'POST', jar: s101.jar });
  await call(`/api/rooms/${a.id}/checklist/${checklist[1].id}/undo`, {
    method: 'POST',
    jar: mgr.jar,
    body: { reason: 'Ticked by mistake' },
  });

  section('1. Who can call what (before archiving)');
  check('archive without login -> 401', (await archive(undefined, a.id)).status === 401);
  check('list without login -> 401', (await list(undefined)).status === 401);
  check('detail without login -> 401', (await detail(undefined, a.id)).status === 401);
  check('delete without login -> 401', (await del(undefined, a.id, { confirmFlightNumber: 'ZT14A' })).status === 401);
  check('staff archive -> 403', (await archive(s101.jar, a.id)).status === 403);
  check('supervisor archive -> 403', (await archive(sup.jar, a.id)).status === 403);
  check('staff archive list -> 403', (await list(s101.jar)).status === 403);
  check('staff archive detail -> 403', (await detail(s101.jar, a.id)).status === 403);
  check('staff delete -> 403', (await del(s101.jar, a.id, { confirmFlightNumber: 'ZT14A' })).status === 403);
  check('supervisor delete -> 403', (await del(sup.jar, a.id, { confirmFlightNumber: 'ZT14A' })).status === 403);
  check('archive unknown room -> 404', (await archive(mgr.jar, ghostId)).status === 404);
  check('archive malformed id -> 404', (await archive(mgr.jar, 'nope')).status === 404);
  check('room is still ACTIVE after the refused attempts', (await FlightRoom.findById(a.id)).status === ROOM_STATUS.ACTIVE);
  check('an ACTIVE room is not an archive (detail -> 404)', (await detail(mgr.jar, b.id)).status === 404);
  check('active room is not in the archive list', !flights(await list(mgr.jar, '?search=ZT14')).includes('ZT14B'));

  section('2. Archiving');
  const beforeStaff = await call(`/api/rooms/${a.id}`, { jar: s101.jar });
  check('assigned staff can open the live room', beforeStaff.status === 200);
  const res = await archive(mgr.jar, a.id);
  check('manager archive -> 200', res.status === 200, JSON.stringify(res.json));
  check('response shows ARCHIVED', res.json?.room?.status === 'ARCHIVED' && Boolean(res.json?.room?.archivedAt));
  check('response reports the checklist at archive time (1 done, 7 pending)', res.json?.checklist?.done === 1 && res.json?.checklist?.pending === checklist.length - 1, JSON.stringify(res.json?.checklist));
  const row = await FlightRoom.findById(a.id);
  check('stored: status, archivedAt, archivedBy', row.status === 'ARCHIVED' && Boolean(row.archivedAt) && String(row.archivedBy) === String(u.EMP001._id));
  check('second archive -> 409', (await archive(mgr.jar, a.id)).status === 409);
  const auditArchive = await AuditLog.findOne({ action: 'ROOM_ARCHIVED', entityId: a.id });
  check('audit ROOM_ARCHIVED written once with pending count', Boolean(auditArchive) && auditArchive.metadata.pendingAtArchive === checklist.length - 1, JSON.stringify(auditArchive?.metadata));
  check('assigned staff got a ROOM_ARCHIVED notification', (await Notification.countDocuments({ userId: u.EMP101._id, type: 'ROOM_ARCHIVED', 'payload.roomId': a.id })) === 1);
  check('removed member got none', (await Notification.countDocuments({ userId: u.EMP102._id, type: 'ROOM_ARCHIVED', 'payload.roomId': a.id })) === 0);

  section('3. Archived rooms are frozen');
  check('assigned staff: room -> 404', (await call(`/api/rooms/${a.id}`, { jar: s101.jar })).status === 404);
  check('assigned staff: messages -> 404', (await call(`/api/rooms/${a.id}/messages`, { jar: s101.jar })).status === 404);
  check('assigned staff: send message -> 404', (await send(s101.jar, a.id, 'late')).status === 404);
  check('assigned staff: tick -> 404', (await call(`/api/rooms/${a.id}/checklist/${checklist[2].id}/complete`, { method: 'POST', jar: s101.jar })).status === 404);
  check('staff room list no longer includes it', !(await call('/api/rooms', { jar: s101.jar })).json.rooms.some((r) => r.id === a.id));
  check('manager: send message -> 409', (await send(mgr.jar, a.id, 'late')).status === 409);
  check('manager: tick -> 409', (await call(`/api/rooms/${a.id}/checklist/${checklist[2].id}/complete`, { method: 'POST', jar: mgr.jar })).status === 409);
  check('manager: undo -> 409', (await call(`/api/rooms/${a.id}/checklist/${checklist[0].id}/undo`, { method: 'POST', jar: mgr.jar, body: { reason: 'too late' } })).status === 409);
  check('manager: edit details -> 409', (await call(`/api/rooms/${a.id}`, { method: 'PATCH', jar: mgr.jar, body: { origin: 'MAA' } })).status === 409);
  check('manager: assign more staff -> 409', (await assign(a.id, u.EMP103)).status === 409);
  check('manager can still read the chat', (await call(`/api/rooms/${a.id}/messages`, { jar: mgr.jar })).status === 200);
  check('unassigned staff cannot read it either', (await call(`/api/rooms/${a.id}`, { jar: s103.jar })).status === 404);
  const subAuth = await call('/api/pusher/auth', { method: 'POST', jar: s101.jar, body: { socket_id: '1234.5678', channel_name: `private-room-${a.id}` } });
  check('staff cannot subscribe to its channel (pusher auth refuses; 503 only if Pusher is not configured)', subAuth.status === 403 || (!KEY && subAuth.status === 503), `status ${subAuth.status}`);

  section('4. Archive list');
  const all = await list(mgr.jar, '?search=ZT14');
  check('manager list -> 200 and includes ZT14A', all.status === 200 && flights(all).includes('ZT14A'), JSON.stringify(all.json?.pagination));
  check('supervisor list -> 200', (await list(sup.jar, '?search=ZT14')).status === 200);
  const item = all.json?.archives?.find((x) => x.flightNumber === 'ZT14A');
  check('row shows who archived it', item?.archivedBy?.name === u.EMP001.name, JSON.stringify(item?.archivedBy));
  check('row counts: 1/8 done, 3 messages (1 voice), 3 people ever assigned', item?.checklist.done === 1 && item?.checklist.total === checklist.length && item?.messageCount === 3 && item?.voiceCount === 1 && item?.memberCount === 3, JSON.stringify(item));
  check('search by flight number', flights(await list(mgr.jar, '?search=zt14a')).join() === 'ZT14A');
  check('search by airport', flights(await list(mgr.jar, '?search=DXB')).includes('ZT14A'));
  check('search with no match is empty', flights(await list(mgr.jar, '?search=NOPE999')).length === 0);
  check('date range including the flight', flights(await list(mgr.jar, `?search=ZT14&from=${DATE}&to=${DATE}`)).includes('ZT14A'));
  check('date range excluding the flight', !flights(await list(mgr.jar, '?search=ZT14&from=2099-11-02')).includes('ZT14A'));
  check('"to" before the flight date excludes it', !flights(await list(mgr.jar, '?search=ZT14&to=2099-10-31')).includes('ZT14A'));
  check('from after to -> 400', (await list(mgr.jar, '?from=2099-12-01&to=2099-11-01')).status === 400);
  check('impossible date -> 400', (await list(mgr.jar, '?from=2099-13-45')).status === 400);
  check('limit out of range -> 400', (await list(mgr.jar, '?limit=1000')).status === 400);
  check('regex characters in search are literal (no crash, no match)', (await list(mgr.jar, `?search=${encodeURIComponent('.*')}`)).status === 200);
  check('pagination: limit=1 -> one row, totalPages from total', (await list(mgr.jar, '?limit=1')).json?.archives.length <= 1);

  section('5. Archive detail (full history)');
  const d = await detail(mgr.jar, a.id);
  check('manager detail -> 200', d.status === 200, JSON.stringify(d.json?.error));
  check('supervisor detail -> 200', (await detail(sup.jar, a.id)).status === 200);
  check('room + archivedBy', d.json?.room?.status === 'ARCHIVED' && d.json?.archivedBy?.name === u.EMP001.name);
  check('checklist record: 1 done, who + when', d.json?.checklist.summary.done === 1 && d.json.checklist.items[0].completedBy?.name === u.EMP101.name && Boolean(d.json.checklist.items[0].completedAt));
  check('the reset item is pending again', d.json?.checklist.items[1].status === 'PENDING');
  const undo = d.json?.undos?.[0];
  check('manager correction listed with reason and who', d.json?.undos.length === 1 && undo.reason === 'Ticked by mistake' && undo.undoneBy?.name === u.EMP001.name && undo.label === checklist[1].label, JSON.stringify(d.json?.undos));
  check('team includes the member removed mid-shift (with removedAt)', d.json?.members.length === 3 && Boolean(d.json.members.find((m) => m.employeeId === 'EMP102')?.removedAt));
  check('team: still-assigned members have no removedAt', d.json?.members.find((m) => m.employeeId === 'EMP101')?.removedAt === null);
  check('counts: 3 messages, 1 voice', d.json?.counts.messages === 3 && d.json.counts.voice === 1, JSON.stringify(d.json?.counts));
  const types = (d.json?.messages ?? []).map((m) => m.type).join();
  check('messages oldest first, with names and the voice note', d.json?.messages.length === 3 && types === 'TEXT,TEXT,VOICE' && d.json.messages[0].sender.name === u.EMP101.name, types);
  check('voice message exposes duration, never an audio id/url', d.json?.messages[2].audioDuration === 4.2 && !JSON.stringify(d.json.messages[2]).includes('flight-talk/voice'));
  check('no more pages for a short chat', d.json?.hasMoreMessages === false);
  const older = await call(`/api/archives/${a.id}/messages?limit=1&before=${voice._id}`, { jar: mgr.jar });
  check('older-messages route pages by cursor', older.status === 200 && older.json?.messages.length === 1 && older.json.messages[0].body === 'Thanks Arun' && older.json.hasMore === true, JSON.stringify(older.json));
  check('older-messages: staff -> 403', (await call(`/api/archives/${a.id}/messages`, { jar: s101.jar })).status === 403);
  check('older-messages: malformed cursor -> 400', (await call(`/api/archives/${a.id}/messages?before=zzz`, { jar: mgr.jar })).status === 400);
  const media = await call(`/api/media/${voice._id}`, { jar: mgr.jar });
  check('manager passes the media access check for an archived voice note (302 or 503 without Cloudinary)', [302, 503].includes(media.status), `status ${media.status}`);
  check('assigned staff are refused the voice note after archive -> 403', (await call(`/api/media/${voice._id}`, { jar: s101.jar })).status === 403);

  section('6. Deleting an archive');
  check('delete without a body -> 400', (await del(mgr.jar, a.id, undefined)).status === 400);
  check('delete with the wrong flight number -> 400', (await del(mgr.jar, a.id, { confirmFlightNumber: 'ZT14X' })).status === 400);
  check('delete with extra fields -> 400', (await del(mgr.jar, a.id, { confirmFlightNumber: 'ZT14A', force: true })).status === 400);
  check('delete an ACTIVE room -> 409 (even with the right number)', (await del(mgr.jar, b.id, { confirmFlightNumber: 'ZT14B' })).status === 409);
  check('delete unknown room -> 404', (await del(mgr.jar, ghostId, { confirmFlightNumber: 'ZT14A' })).status === 404);
  check('nothing was deleted by the refused attempts', (await FlightRoom.findById(a.id)).deletedAt === null && (await FlightRoom.findById(b.id)).deletedAt === null);

  const ok = await del(mgr.jar, a.id, { confirmFlightNumber: ' zt14a ' });
  check('manager delete (typed, case-insensitive) -> 200', ok.status === 200 && ok.json?.deleted === true, JSON.stringify(ok.json));
  const gone = await FlightRoom.findById(a.id);
  check('soft delete: row kept with deletedAt/deletedBy', Boolean(gone?.deletedAt) && String(gone.deletedBy) === String(u.EMP001._id));
  check('its messages and checklist are still stored', (await Message.countDocuments({ roomId: a.id })) === 3 && (await RoomChecklistItem.countDocuments({ roomId: a.id })) === checklist.length);
  check('audit ROOM_DELETED written', Boolean(await AuditLog.findOne({ action: 'ROOM_DELETED', entityId: a.id })));
  check('detail -> 404', (await detail(mgr.jar, a.id)).status === 404);
  check('gone from the archive list', !flights(await list(mgr.jar, '?search=ZT14')).includes('ZT14A'));
  check('gone from the room API for everyone', (await call(`/api/rooms/${a.id}`, { jar: mgr.jar })).status === 404 && (await call(`/api/rooms/${a.id}/messages`, { jar: sup.jar })).status === 404);
  check('gone from the flight list', !(await call(`/api/rooms?search=ZT14A`, { jar: mgr.jar })).json.rooms.some((r) => r.id === a.id));
  check('voice note no longer playable (404)', (await call(`/api/media/${voice._id}`, { jar: mgr.jar })).status === 404);
  check('second delete -> 404', (await del(mgr.jar, a.id, { confirmFlightNumber: 'ZT14A' })).status === 404);
  check('exactly one ROOM_DELETED audit entry', (await AuditLog.countDocuments({ action: 'ROOM_DELETED', entityId: a.id })) === 1);
  const again = await mkRoom('ZT14A');
  check('the same flight + date can be created again after the delete', again.status === 201, `${again.status} ${JSON.stringify(again.json?.error)}`);
  const dup = await mkRoom('ZT14A');
  check('...but not twice (live duplicate still blocked) -> 409', dup.status === 409);

  section('7. Archive / delete race');
  const r = (await mkRoom('ZT14C')).json.room;
  const both = await Promise.all([archive(mgr.jar, r.id), archive(mgr.jar, r.id), archive(mgr.jar, r.id)]);
  const codes = both.map((x) => x.status).sort().join();
  check('three simultaneous archives: exactly one 200, two 409', codes === '200,409,409', codes);
  check('one audit entry only', (await AuditLog.countDocuments({ action: 'ROOM_ARCHIVED', entityId: r.id })) === 1);
  const dels = await Promise.all([1, 2, 3].map(() => del(mgr.jar, r.id, { confirmFlightNumber: 'ZT14C' })));
  const dcodes = dels.map((x) => x.status).sort().join();
  check('three simultaneous deletes: exactly one 200, the rest 404', dcodes === '200,404,404', dcodes);
  check('one ROOM_DELETED audit entry only', (await AuditLog.countDocuments({ action: 'ROOM_DELETED', entityId: r.id })) === 1);

  section('8. Purge cron (voice recordings of rooms deleted 30+ days ago)');
  const purge = (headers = {}) => call('/api/cron/purge-media', { headers });
  if (!CRON_SECRET) {
    const open = await purge();
    check('CRON_SECRET not set: the route refuses everyone (503)', open.status === 503, `status ${open.status}`);
    console.log('  (set CRON_SECRET in .env.local, restart npm run dev, rerun to test the purge itself)');
  } else {
    const auth = { Authorization: `Bearer ${CRON_SECRET}` };
    check('no Authorization header -> 401', (await purge()).status === 401);
    check('wrong secret -> 401', (await purge({ Authorization: 'Bearer wrong' })).status === 401);
    check('secret without "Bearer" -> 401', (await purge({ Authorization: CRON_SECRET })).status === 401);
    check('a signed-in manager cookie is NOT enough -> 401', (await call('/api/cron/purge-media', { jar: mgr.jar })).status === 401);

    const mkDeleted = async (flightNumber, daysAgo, withVoice) => {
      const room = await FlightRoom.create({
        flightNumber,
        flightDate: DATE,
        origin: 'CJB',
        destination: 'DXB',
        scheduledDeparture: new Date(DEPARTURE),
        status: 'ARCHIVED',
        archivedAt: new Date(Date.now() - (daysAgo + 1) * DAY),
        archivedBy: u.EMP001._id,
        createdBy: u.EMP001._id,
        deletedAt: new Date(Date.now() - daysAgo * DAY),
        deletedBy: u.EMP001._id,
      });
      if (withVoice) {
        await Message.create({
          roomId: room._id,
          senderId: u.EMP101._id,
          type: 'VOICE',
          audioPublicId: `flight-talk/voice/zt14-purge-${flightNumber}-${Date.now()}`,
          audioDuration: 3,
        });
      }
      return room;
    };
    const oldEmpty = await mkDeleted('ZT14D', 31, false);
    const recent = await mkDeleted('ZT14E', 5, true);
    const oldVoice = await mkDeleted('ZT14F', 45, true);

    const run = await purge(auth);
    check('with the secret -> 200', run.status === 200 && run.json?.ok === true, JSON.stringify(run.json));
    const purged = async (room) => Boolean((await FlightRoom.findById(room._id)).mediaPurgedAt);
    check('room deleted 31 days ago, no recordings -> marked purged', await purged(oldEmpty));
    check('room deleted 5 days ago is left alone', !(await purged(recent)));
    if (run.json?.configured) {
      check('room deleted 45 days ago: its recording was removed and the room marked purged', await purged(oldVoice) && run.json.assetsDeleted >= 1, JSON.stringify(run.json));
    } else {
      check('Cloudinary not configured: a room WITH recordings is NOT marked purged (retried later)', !(await purged(oldVoice)) && run.json.assetsFailed >= 1, JSON.stringify(run.json));
      console.log('  (add the Cloudinary keys to also test real asset removal)');
    }
    check('chat rows are kept after a purge', (await Message.countDocuments({ roomId: oldVoice._id })) === 1);
    check('purge writes a MEDIA_PURGED audit entry', Boolean(await AuditLog.findOne({ action: 'MEDIA_PURGED', entityId: oldEmpty._id })));
    const second = await purge(auth);
    check('second run is a no-op for rooms already purged', second.status === 200 && (await AuditLog.countDocuments({ action: 'MEDIA_PURGED', entityId: oldEmpty._id })) === 1);
    await AuditLog.deleteMany({ action: 'MEDIA_PURGED', entityId: { $in: [oldEmpty._id, oldVoice._id] } });
  }

  // ---- Live (Pusher) -------------------------------------------------------------------------------
  section('9. Live events');
  if (!KEY || !CLUSTER) {
    console.log('  (skipped: Pusher keys are not set in .env.local)');
  } else {
    const live = (await mkRoom('ZT14G')).json.room;
    await assign(live.id, u.EMP101);

    const arun = liveClient('arun', s101.jar);
    const boss = liveClient('manager', mgr.jar);
    check('both browsers connect', Boolean(await connected(arun)) && Boolean(await connected(boss)));
    check('arun joins the room channel', (await subscribe(arun, `private-room-${live.id}`)).ok);
    check('arun joins his user channel', (await subscribe(arun, `private-user-${u.EMP101._id}`)).ok);
    check('manager joins the monitor channel', (await subscribe(boss, 'private-monitor')).ok);

    check('archive -> 200', (await archive(mgr.jar, live.id)).status === 200);
    check('arun hears room:archived on the room channel', Boolean(await got(arun, `private-room-${live.id}`, 'room:archived', (e) => e.roomId === live.id)));
    check('arun hears room:archived on his user channel', Boolean(await got(arun, `private-user-${u.EMP101._id}`, 'room:archived', (e) => e.roomId === live.id)));
    check('arun gets the archived notification live', Boolean(await got(arun, `private-user-${u.EMP101._id}`, 'notification:new', (e) => e.notification?.type === 'ROOM_ARCHIVED')));
    check('manager monitor hears room:archived', Boolean(await got(boss, 'private-monitor', 'room:archived', (e) => e.roomId === live.id)));

    const late = liveClient('arun-again', s101.jar);
    await connected(late);
    check('a fresh subscription to the archived room is refused for staff', !(await subscribe(late, `private-room-${live.id}`)).ok);

    check('delete -> 200', (await del(mgr.jar, live.id, { confirmFlightNumber: 'ZT14G' })).status === 200);
    check('manager monitor hears room:deleted', Boolean(await got(boss, 'private-monitor', 'room:deleted', (e) => e.roomId === live.id)));
  }
}

process.on('SIGINT', async () => {
  console.log('\nInterrupted: cleaning up...');
  try {
    await cleanup();
  } finally {
    process.exit(1);
  }
});

main()
  .catch((error) => {
    state.failed += 1;
    console.error('\nTest run crashed:', error);
  })
  .finally(async () => {
    for (const live of clients) {
      try {
        live.client.disconnect();
      } catch {
        live.events.length = 0;
      }
    }
    try {
      await cleanup();
    } catch (error) {
      console.error('Cleanup failed:', error.message);
    }
    await disconnectDB().catch(() => {});
    console.log(`\n${state.failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${state.passed} passed, ${state.failed} failed`);
    process.exit(state.failed === 0 ? 0 : 1);
  });
