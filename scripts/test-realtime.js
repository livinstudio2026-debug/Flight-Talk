/**
 * Phase 10 check: Pusher channel authorization (REST) and live events (real WebSocket connections).
 *
 *   Terminal 1:  npm run dev          (with the PUSHER_* keys in .env.local)
 *   Terminal 2:  npm run test:realtime
 *
 * Part A needs only the dev server. Part B opens real connections to your Pusher app (a handful of
 * connections and a few dozen messages: nothing for the free Sandbox plan).
 *
 * Creates temporary rooms (flight numbers ZT10A, ZT10B, ZT10C on 2099-06-01) and removes them
 * afterwards. Briefly deactivates Charan (EMP103) and reactivates him.
 */
import mongoose from 'mongoose';
import Pusher from 'pusher-js';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  AuditLog,
  FlightRoom,
  Notification,
  RateLimit,
  RoomChecklistItem,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-06-01';
const DEPARTURE = new Date('2099-06-01T12:00:00.000Z');
const KEY = process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY;
const CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER;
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
  const rooms = await FlightRoom.find({ flightNumber: /^ZT10/ });
  const roomIds = rooms.map((r) => r._id);
  const items = await RoomChecklistItem.find({ roomId: { $in: roomIds } }).select('_id');
  await AuditLog.deleteMany({
    $or: [
      { entity: 'RoomChecklistItem', entityId: { $in: items.map((i) => i._id) } },
      { entity: 'FlightRoom', entityId: { $in: roomIds } },
    ],
  });
  await Notification.deleteMany({ 'payload.roomId': { $in: roomIds.map(String) } });
  await RoomChecklistItem.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await User.updateMany({ employeeId: 'EMP103' }, { $set: { isActive: true } });
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

// ---- REST helpers -----------------------------------------------------------------------------
const rest = (jar) => ({
  auth: (channel, socketId = '1234.5678') =>
    call('/api/pusher/auth', { method: 'POST', jar, body: { socket_id: socketId, channel_name: channel } }),
  userAuth: (socketId = '1234.5678') =>
    call('/api/pusher/user-auth', { method: 'POST', jar, body: { socket_id: socketId } }),
  complete: (roomId, itemId) =>
    call(`/api/rooms/${roomId}/checklist/${itemId}/complete`, { method: 'POST', jar }),
  undo: (roomId, itemId, reason) =>
    call(`/api/rooms/${roomId}/checklist/${itemId}/undo`, { method: 'POST', jar, body: { reason } }),
  assign: (roomId, userIds) =>
    call(`/api/rooms/${roomId}/members`, { method: 'POST', jar, body: { userIds } }),
  remove: (roomId, userId) => call(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE', jar }),
  createRoom: (body) => call('/api/rooms', { method: 'POST', jar, body }),
  setActive: (userId, isActive) =>
    call(`/api/users/${userId}/status`, { method: 'PATCH', jar, body: { isActive } }),
});

// ---- live (WebSocket) helpers -----------------------------------------------------------------
function liveClient(label, jar) {
  const forward = (endpoint, body, callback) =>
    call(endpoint, { method: 'POST', jar, body }).then((res) =>
      res.status === 200 && res.json?.auth
        ? callback(null, res.json)
        : callback(new Error(`HTTP ${res.status}`), null),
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
  const live = { label, client, events: [], states: [] };
  client.connection.bind('state_change', ({ current }) => live.states.push(current));
  clients.push(live);
  return live;
}

const connected = (live) => waitFor(() => live.client.connection.state === 'connected', 12000);

/** Resolves { ok: true } or { ok: false, reason } and records every app event it later receives. */
function subscribe(live, name) {
  return new Promise((resolve) => {
    const channel = live.client.subscribe(name);
    const timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), 12000);
    channel.bind('pusher:subscription_succeeded', () => {
      clearTimeout(timer);
      resolve({ ok: true });
    });
    channel.bind('pusher:subscription_error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, reason: error?.error ?? 'error', status: error?.status });
    });
    channel.bind_global((event, data) => {
      if (!event.startsWith('pusher')) live.events.push({ channel: name, event, data, at: Date.now() });
    });
  });
}

const received = (live, event, predicate = () => true, ms = 8000) =>
  waitFor(() => live.events.find((e) => e.event === event && predicate(e.data)), ms);
const count = (live, event, predicate = () => true) =>
  live.events.filter((e) => e.event === event && predicate(e.data)).length;

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  if (!KEY || !CLUSTER) {
    console.error('Pusher keys are missing. Put the six PUSHER_* / NEXT_PUBLIC_PUSHER_* values in .env.local.');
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
  await User.updateMany(
    { employeeId: { $in: Object.keys(u) } },
    { $set: { mustChangePassword: false, isActive: true } },
  );

  const mkRoom = (flightNumber, extra = {}) =>
    FlightRoom.create({
      flightNumber,
      flightDate: DATE,
      origin: 'CJB',
      destination: 'DXB',
      scheduledDeparture: DEPARTURE,
      createdBy: u.EMP001._id,
      ...extra,
    });
  const mkItems = (roomId, n) =>
    RoomChecklistItem.insertMany(
      Array.from({ length: n }, (_, i) => ({
        roomId,
        label: `ZT10 item ${i + 1}`,
        sortOrder: i + 1,
        status: 'PENDING',
      })),
    );
  const assign = (room, user) =>
    RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id });

  const roomA = await mkRoom('ZT10A');
  const roomB = await mkRoom('ZT10B', {
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: u.EMP001._id,
  });
  const itemsA = await mkItems(roomA._id, 4);
  await mkItems(roomB._id, 1);
  await assign(roomA, u.EMP101); // Arun
  await assign(roomA, u.EMP102); // Bala   (Charan is deliberately NOT assigned)
  await assign(roomB, u.EMP101);

  const A = String(roomA._id);
  const B = String(roomB._id);
  const item = (n) => String(itemsA[n - 1]._id);
  const room = (id) => `private-room-${id}`;
  const userCh = (id) => `private-user-${id}`;

  const anon = rest(undefined);
  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const s103 = await loginAs('EMP103');
  const m = rest(mgr.jar);
  const sp = rest(sup.jar);
  const a101 = rest(s101.jar);
  const a102 = rest(s102.jar);
  const a103 = rest(s103.jar);

  // =========================================================================================
  // PART A: channel authorization over REST (no WebSocket needed)
  // =========================================================================================
  section('A0. Server is configured');
  let r = await m.auth('private-monitor');
  if (r.status === 503) {
    console.error('  /api/pusher/auth answered 503: the dev server has no Pusher keys. Add them to .env.local and RESTART npm run dev.');
    process.exit(1);
  }
  check('manager can get an auth signature for private-monitor', r.status === 200 && typeof r.json?.auth === 'string', `${r.status}`);
  check(
    'the signature starts with your Pusher key (so keys and cluster match the dashboard)',
    r.json?.auth?.startsWith(`${KEY}:`),
    r.json?.auth?.slice(0, 12),
  );

  section('A1. Unauthenticated and bad requests');
  check('no login -> 401', (await anon.auth('private-monitor')).status === 401);
  check('user-auth without login -> 401', (await anon.userAuth()).status === 401);
  r = await call('/api/pusher/auth', { method: 'POST', jar: mgr.jar, body: { channel_name: 'private-monitor' } });
  check('missing socket_id -> 400', r.status === 400, r.status);
  r = await call('/api/pusher/auth', { method: 'POST', jar: mgr.jar, body: { socket_id: '1234.5678' } });
  check('missing channel_name -> 400', r.status === 400, r.status);
  r = await call('/api/pusher/auth', { method: 'POST', jar: mgr.jar, body: { socket_id: 'x', channel_name: 'private-monitor' } });
  check('malformed socket_id -> 400', r.status === 400, r.status);
  {
    // pusher-js itself posts a form, not JSON
    const cookie = [...s101.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(`${BASE}/api/pusher/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: new URLSearchParams({ socket_id: '1234.5678', channel_name: room(A) }),
    });
    check('form-encoded body (what pusher-js sends) works -> 200', res.status === 200, res.status);
  }

  section('A2. Room channels follow the same rules as the REST API');
  check('assigned staff -> 200', (await a101.auth(room(A))).status === 200);
  check('manager -> 200', (await m.auth(room(A))).status === 200);
  check('supervisor -> 200', (await sp.auth(room(A))).status === 200);
  check('unassigned staff -> 403', (await a103.auth(room(A))).status === 403);
  check('staff cannot subscribe to an ARCHIVED room -> 403', (await a101.auth(room(B))).status === 403);
  check('manager can subscribe to an archived room -> 200', (await m.auth(room(B))).status === 200);
  check('unknown room -> 403', (await m.auth(room(ghostId))).status === 403);
  check('malformed room id -> 403', (await m.auth('private-room-not-an-id')).status === 403);

  section('A3. Monitor and user channels');
  check('manager -> private-monitor 200', (await m.auth('private-monitor')).status === 200);
  check('supervisor -> private-monitor 200', (await sp.auth('private-monitor')).status === 200);
  check('staff -> private-monitor 403', (await a101.auth('private-monitor')).status === 403);
  check('own user channel -> 200', (await a101.auth(userCh(u.EMP101._id))).status === 200);
  check("someone else's user channel -> 403", (await a101.auth(userCh(u.EMP102._id))).status === 403);
  check("even a manager cannot take someone else's user channel -> 403", (await m.auth(userCh(u.EMP101._id))).status === 403);
  check('presence channel -> 403', (await m.auth(`presence-room-${A}`)).status === 403);
  check('public channel -> 403', (await m.auth(`room-${A}`)).status === 403);
  check('unknown private channel -> 403', (await m.auth('private-anything')).status === 403);

  section('A4. User authentication (lets the server cut a user off)');
  r = await a101.userAuth();
  check(
    'signed-in user gets a signature for THEIR id only',
    r.status === 200 && r.json?.auth?.startsWith(`${KEY}:`) && JSON.parse(r.json.user_data).id === String(u.EMP101._id),
    JSON.stringify(r.json),
  );

  // =========================================================================================
  // PART B: live events over real WebSocket connections
  // =========================================================================================
  section('B1. Connect');
  const arun = liveClient('arun', s101.jar);
  const charan = liveClient('charan', s103.jar);
  const boss = liveClient('manager', mgr.jar);
  const online = await Promise.all([connected(arun), connected(charan), connected(boss)]);
  check('three browsers connect to Pusher', online.every(Boolean), arun.states.join('>'));
  if (!online.every(Boolean)) {
    console.error('  Could not connect. Check PUSHER_KEY / cluster and your internet connection.');
    return;
  }
  arun.client.signin();
  charan.client.signin();
  const signedIn = await waitFor(() => arun.client.user?.user_data, 8000);
  check('Arun signs in as a user (needed for terminate)', signedIn?.id === String(u.EMP101._id), JSON.stringify(signedIn));
  check('Charan signs in as a user too', Boolean(await waitFor(() => charan.client.user?.user_data, 8000)));

  section('B2. Subscriptions are accepted or refused by the server');
  const sArunRoom = await subscribe(arun, room(A));
  check('Arun (assigned) subscribes to room A', sArunRoom.ok, JSON.stringify(sArunRoom));
  const sArunMonitor = await subscribe(arun, 'private-monitor');
  check('Arun (staff) is refused private-monitor', !sArunMonitor.ok && /403/.test(sArunMonitor.reason), JSON.stringify(sArunMonitor));
  check('Arun subscribes to his own user channel', (await subscribe(arun, userCh(u.EMP101._id))).ok);
  const sArunOther = await subscribe(arun, userCh(u.EMP102._id));
  check("Arun is refused Bala's user channel", !sArunOther.ok && /403/.test(sArunOther.reason), JSON.stringify(sArunOther));
  const sCharanRoom = await subscribe(charan, room(A));
  check('Charan (NOT assigned) is refused room A', !sCharanRoom.ok && /403/.test(sCharanRoom.reason), JSON.stringify(sCharanRoom));
  check('Charan subscribes to his own user channel', (await subscribe(charan, userCh(u.EMP103._id))).ok);
  check('manager subscribes to private-monitor', (await subscribe(boss, 'private-monitor')).ok);
  check('manager subscribes to room A', (await subscribe(boss, room(A))).ok);

  section('B3. A tick reaches everyone who should see it');
  const t0 = Date.now();
  r = await a102.complete(A, item(1)); // Bala ticks
  check('Bala ticks item 1 (REST) -> 200', r.status === 200 && r.json?.changed === true, r.status);
  const isItem1 = (d) => d?.item?.id === item(1) && d.kind === 'completed';
  const gotArun = await received(arun, 'checklist:updated', isItem1);
  check('Arun receives checklist:updated live', Boolean(gotArun));
  if (gotArun) console.log(`      (arrived ${gotArun.at - t0} ms after the click)`);
  const d1 = gotArun?.data;
  check(
    'the event carries who, what and the new progress',
    d1?.item?.status === 'DONE' &&
      d1.item.completedBy?.employeeId === 'EMP102' &&
      d1.summary?.done === 1 &&
      d1.summary?.total === 4 &&
      d1.flightNumber === 'ZT10A' &&
      d1.actor?.name === u.EMP102.name,
    JSON.stringify(d1),
  );
  check('the manager receives it on the room channel', Boolean(await received(boss, 'checklist:updated', isItem1)));
  check(
    'and on the monitor channel',
    Boolean(await received(boss, 'checklist:updated', isItem1)) &&
      boss.events.some((e) => e.channel === 'private-monitor' && e.event === 'checklist:updated'),
  );
  await sleep(1500);
  check('unassigned Charan receives nothing from room A', count(charan, 'checklist:updated') === 0);

  r = await m.undo(A, item(1), 'ticked by mistake');
  check('manager undoes it (REST) -> 200', r.status === 200, r.status);
  const undone = await received(arun, 'checklist:updated', (d) => d?.item?.id === item(1) && d.kind === 'undone');
  check(
    'Arun receives the undo: item PENDING, nobody recorded, progress 0',
    Boolean(undone) &&
      undone.data.item.status === 'PENDING' &&
      undone.data.item.completedBy === null &&
      undone.data.summary.done === 0,
    JSON.stringify(undone?.data),
  );

  section('B4. A burst of taps produces ONE live event');
  const tappers = [m, sp, a101, a102];
  const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => tappers[i % 4].complete(A, item(2))));
  check('all 8 simultaneous taps answered 200', burst.every((x) => x.status === 200), burst.map((x) => x.status).join());
  await received(arun, 'checklist:updated', (d) => d?.item?.id === item(2));
  await sleep(2500); // give any duplicate time to show up
  check(
    'Arun received exactly ONE event for item 2',
    count(arun, 'checklist:updated', (d) => d?.item?.id === item(2)) === 1,
    count(arun, 'checklist:updated', (d) => d?.item?.id === item(2)),
  );

  section('B5. Assigning someone is announced');
  r = await m.assign(A, [String(u.EMP103._id)]);
  check('manager assigns Charan (REST) -> 201', r.status === 201, r.status);
  const added = await received(charan, 'member:added');
  check(
    "Charan hears about it on his own channel, with the flight number",
    Boolean(added) && added.data.flightNumber === 'ZT10A' && added.channel === userCh(u.EMP103._id),
    JSON.stringify(added?.data),
  );
  check(
    'the room channel and the monitor are told too',
    Boolean(await received(arun, 'member:added', (d) => d?.member?.employeeId === 'EMP103')) &&
      boss.events.some((e) => e.channel === 'private-monitor' && e.event === 'member:added'),
  );
  check('Charan can now subscribe to room A', (await a103.auth(room(A))).status === 200);

  section('B6. Removing someone cuts them off');
  const before = arun.states.length;
  r = await m.remove(A, String(u.EMP101._id));
  check('manager removes Arun (REST) -> 200', r.status === 200, r.status);
  const removed = await received(
    arun,
    'member:removed',
    (d) => d?.userId === String(u.EMP101._id),
  );
  check('Arun is told he was removed', Boolean(removed), 'no member:removed event');
  check('the monitor is told too', Boolean(await received(boss, 'member:removed', (d) => d?.userId === String(u.EMP101._id))));
  check('Arun is now refused room A -> 403', (await a101.auth(room(A))).status === 403);
  const dropped = await waitFor(() => arun.states.length > before, 8000);
  console.log(
    dropped
      ? `  INFO  terminateUserConnections works on your plan: Arun's connection was closed (${arun.states.slice(before).join(' > ')}).`
      : '  INFO  Arun\'s connection was NOT closed. terminateUserConnections may not be available on your Pusher plan.\n        Access is still safe: every subscription is re-authorized, and the server refuses removed staff (check above).',
  );

  section('B7. Creating a room appears on the monitor');
  r = await m.createRoom({
    flightNumber: 'ZT10C',
    flightDate: DATE,
    origin: 'CJB',
    destination: 'BOM',
    scheduledDeparture: DEPARTURE.toISOString(),
  });
  check('manager creates ZT10C (REST) -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  const created = await received(boss, 'room:created', (d) => d?.room?.flightNumber === 'ZT10C');
  check('the monitor receives room:created', Boolean(created), 'no room:created event');
  check('a staff member never receives monitor events', count(charan, 'room:created') === 0);

  section('B8. Deactivating an account');
  const charanBefore = charan.states.length;
  r = await m.setActive(String(u.EMP103._id), false);
  check('manager deactivates Charan (REST) -> 200', r.status === 200, r.status);
  check('Charan can no longer get channel signatures -> 401', (await a103.auth(userCh(u.EMP103._id))).status === 401);
  check('...or sign in a connection -> 401', (await a103.userAuth()).status === 401);
  console.log(
    (await waitFor(() => charan.states.length > charanBefore, 6000))
      ? '  INFO  Charan\'s open connection was closed by the server.'
      : '  INFO  Charan\'s open connection stayed up. terminateUserConnections may not be available on your Pusher plan;\n        the server still refuses every new request and subscription (checks above).',
  );
  r = await m.setActive(String(u.EMP103._id), true);
  check('manager reactivates Charan', r.status === 200, r.status);
}

process.on('SIGINT', async () => {
  console.log('\nInterrupted: cleaning up...');
  try {
    for (const live of clients) live.client.disconnect();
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
        /* ignore */
      }
    }
    try {
      await cleanup();
    } catch (error) {
      console.error('Cleanup failed:', error.message);
    }
    await disconnectDB().catch(() => {});
    console.log(
      `\n${state.failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${state.passed} passed, ${state.failed} failed`,
    );
    process.exit(state.failed === 0 ? 0 : 1);
  });
