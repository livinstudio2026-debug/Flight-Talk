/**
 * Phase 11 check: text chat (REST) and live delivery (Pusher).
 *
 *   Terminal 1:  npm run dev          (with the PUSHER_* keys in .env.local for Part B)
 *   Terminal 2:  npm run test:chat
 *
 * Part A needs only the dev server. Part B opens real Pusher connections and is skipped when the
 * keys are missing.
 *
 * Creates temporary rooms (flight numbers ZT11A-ZT11E on 2099-07-01) and their messages, and
 * removes them afterwards.
 */
import mongoose from 'mongoose';
import Pusher from 'pusher-js';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  FlightRoom,
  Message,
  RateLimit,
  RoomMember,
  RoomRead,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-07-01';
const DEPARTURE = new Date('2099-07-01T12:00:00.000Z');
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
  const rooms = await FlightRoom.find({ flightNumber: /^ZT11/ });
  const roomIds = rooms.map((r) => r._id);
  await Message.deleteMany({ roomId: { $in: roomIds } });
  await RoomRead.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^(login|msg):/ } });
}

const api = (jar) => ({
  list: (roomId, qs = '') => call(`/api/rooms/${roomId}/messages${qs}`, { jar }),
  send: (roomId, body) => call(`/api/rooms/${roomId}/messages`, { method: 'POST', jar, body }),
  read: (roomId, body) => call(`/api/rooms/${roomId}/read`, { method: 'POST', jar, body }),
  rooms: (qs = '') => call(`/api/rooms${qs}`, { jar }),
  auth: (channel, socketId = '1234.5678') =>
    call('/api/pusher/auth', {
      method: 'POST',
      jar,
      body: { socket_id: socketId, channel_name: channel },
    }),
});

/** POST a raw (possibly invalid) body with the session cookie. */
async function rawPost(path, jar, raw) {
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: raw,
  });
  return res.status;
}

// ---- live (WebSocket) helpers ------------------------------------------------------------------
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
      customHandler: ({ socketId }, cb) =>
        forward('/api/pusher/user-auth', { socket_id: socketId }, cb),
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
    const timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), 12000);
    channel.bind('pusher:subscription_succeeded', () => {
      clearTimeout(timer);
      resolve({ ok: true });
    });
    channel.bind('pusher:subscription_error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, reason: error?.error ?? 'error' });
    });
    channel.bind_global((event, data) => {
      if (!event.startsWith('pusher')) live.events.push({ channel: name, event, data });
    });
  });
}

const got = (live, channel, predicate = () => true, ms = 8000) =>
  waitFor(
    () =>
      live.events.find(
        (e) => e.channel === channel && e.event === 'message:new' && predicate(e.data),
      ),
    ms,
  );
const countOn = (live, channel, predicate = () => true) =>
  live.events.filter((e) => e.channel === channel && e.event === 'message:new' && predicate(e.data))
    .length;

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();
  await Message.syncIndexes(); // the idempotency test relies on the (roomId, senderId, clientId) index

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
  const assign = (room, user) =>
    RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id });

  const roomA = await mkRoom('ZT11A'); // main room: Arun + Bala (Charan is NOT assigned)
  const roomB = await mkRoom('ZT11B', {
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: u.EMP001._id,
  });
  const roomC = await mkRoom('ZT11C'); // pagination + unread
  const roomD = await mkRoom('ZT11D'); // rate limit
  await assign(roomA, u.EMP101);
  await assign(roomA, u.EMP102);
  await assign(roomB, u.EMP101);
  await assign(roomC, u.EMP101);
  await assign(roomC, u.EMP102);
  await assign(roomD, u.EMP102);
  const [A, B, C, D] = [roomA, roomB, roomC, roomD].map((r) => String(r._id));

  const anon = api(undefined);
  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const s103 = await loginAs('EMP103');
  const m = api(mgr.jar);
  const sp = api(sup.jar);
  const a101 = api(s101.jar);
  const a102 = api(s102.jar);
  const a103 = api(s103.jar);

  // ---- 1. unauthenticated ----------------------------------------------------------------------
  section('1. Unauthenticated');
  check('GET messages -> 401', (await anon.list(A)).status === 401);
  check('POST message -> 401', (await anon.send(A, { body: 'hi' })).status === 401);
  check('POST read -> 401', (await anon.read(A, {})).status === 401);

  // ---- 2. sending ------------------------------------------------------------------------------
  section('2. Sending a text message');
  let r = await a101.send(A, { body: '  Fuel truck arrived at stand 14  ' });
  check('assigned staff POST -> 201', r.status === 201, r.status);
  check(
    'body is trimmed',
    r.json?.message?.body === 'Fuel truck arrived at stand 14',
    r.json?.message?.body,
  );
  check(
    'carries sender name, employee id and role',
    r.json?.message?.sender?.name === u.EMP101.name &&
      r.json.message.sender.employeeId === 'EMP101' &&
      r.json.message.sender.role === 'STAFF',
    JSON.stringify(r.json?.message?.sender),
  );
  check('carries a timestamp', !Number.isNaN(Date.parse(r.json?.message?.createdAt)));
  check(
    'type is TEXT and created:true',
    r.json?.message?.type === 'TEXT' && r.json?.created === true,
  );
  check('saved in the database', (await Message.countDocuments({ roomId: roomA._id })) === 1);
  check(
    'response never leaks internals (no __v, no senderId object)',
    r.json?.message && !('__v' in r.json.message) && !('senderId' in r.json.message),
  );

  r = await m.send(A, { body: 'Manager here: gate change to 22' });
  check('manager can post in any room -> 201', r.status === 201, r.status);
  check('manager message shows role MANAGER', r.json?.message?.sender?.role === 'MANAGER');
  r = await sp.send(A, { body: 'Supervisor ack' });
  check('supervisor can post -> 201', r.status === 201, r.status);

  // ---- 3. validation ---------------------------------------------------------------------------
  section('3. Validation and sanitising');
  check('empty body -> 400', (await a101.send(A, { body: '' })).status === 400);
  check('whitespace-only body -> 400', (await a101.send(A, { body: '   \n\t ' })).status === 400);
  check('missing body -> 400', (await a101.send(A, {})).status === 400);
  check('non-string body -> 400', (await a101.send(A, { body: 42 })).status === 400);
  check(
    'unknown field (role) -> 400',
    (await a101.send(A, { body: 'x', role: 'MANAGER' })).status === 400,
  );
  check(
    'bad clientId -> 400',
    (await a101.send(A, { body: 'x', clientId: 'no spaces allowed' })).status === 400,
  );
  check(
    'invalid JSON -> 400',
    (await rawPost(`/api/rooms/${A}/messages`, s101.jar, '{oops')) === 400,
  );
  check('1001 characters -> 400', (await a101.send(A, { body: 'a'.repeat(1001) })).status === 400);
  check(
    'exactly 1000 characters -> 201',
    (await a101.send(A, { body: 'b'.repeat(1000) })).status === 201,
  );
  r = await a101.send(A, { body: 'one\u0000two\u202Ethree' });
  check(
    'control and bidi-override characters are removed',
    r.json?.message?.body === 'onetwothree',
    r.json?.message?.body,
  );
  r = await a101.send(A, { body: '<script>alert(1)</script>' });
  check(
    '<script> is stored as plain text (React escapes it on screen)',
    r.status === 201 && r.json.message.body === '<script>alert(1)</script>',
  );
  r = await a101.send(A, { body: 'line one\r\nline two' });
  check('line breaks kept (normalised to \\n)', r.json?.message?.body === 'line one\nline two');

  // ---- 4. access control -----------------------------------------------------------------------
  section('4. Who can read and write');
  check('unassigned staff GET -> 404', (await a103.list(A)).status === 404);
  check('unassigned staff POST -> 404', (await a103.send(A, { body: 'let me in' })).status === 404);
  check('unassigned staff read -> 404', (await a103.read(A, {})).status === 404);
  check('unknown room -> 404', (await a101.list(ghostId)).status === 404);
  check('malformed room id -> 404', (await a101.list('not-an-id')).status === 404);
  check('assigned staff GET -> 200', (await a101.list(A)).status === 200);
  check('supervisor GET (any room) -> 200', (await sp.list(A)).status === 200);
  check('manager GET (any room) -> 200', (await m.list(C)).status === 200);
  check(
    'staff cannot read a room they are not in (room C for Charan)',
    (await a103.list(C)).status === 404,
  );
  check(
    'nothing from Charan was saved in any of the test rooms',
    (await Message.countDocuments({
      roomId: { $in: [roomA._id, roomB._id, roomC._id, roomD._id] },
      senderId: u.EMP103._id,
    })) === 0,
  );

  // ---- 5. archived rooms -----------------------------------------------------------------------
  section('5. Archived room is read-only');
  await Message.create({
    roomId: roomB._id,
    senderId: u.EMP101._id,
    type: 'TEXT',
    body: 'old message',
  });
  check('staff GET archived -> 404', (await a101.list(B)).status === 404);
  check('staff POST archived -> 404', (await a101.send(B, { body: 'hello?' })).status === 404);
  r = await m.list(B);
  check(
    'manager can READ the archive -> 200 with history',
    r.status === 200 && r.json?.messages?.length === 1,
    r.status,
  );
  check('manager POST archived -> 409', (await m.send(B, { body: 'hello?' })).status === 409);
  check('supervisor POST archived -> 409', (await sp.send(B, { body: 'hello?' })).status === 409);
  check(
    'nothing new was saved in the archive',
    (await Message.countDocuments({ roomId: roomB._id })) === 1,
  );

  // ---- 6. retries never duplicate -------------------------------------------------------------
  section('6. Retry safety (clientId)');
  const cid = 'retry-test-0001';
  const before = await Message.countDocuments({ roomId: roomA._id });
  const first = await a101.send(A, { body: 'Bags loaded', clientId: cid });
  const again = await a101.send(A, { body: 'Bags loaded', clientId: cid });
  check(
    'first send -> 201 created:true',
    first.status === 201 && first.json?.created === true,
    first.status,
  );
  check(
    'same clientId again -> 200 created:false',
    again.status === 200 && again.json?.created === false,
    again.status,
  );
  check('same message id comes back', first.json?.message?.id === again.json?.message?.id);
  check(
    'only ONE row was saved',
    (await Message.countDocuments({ roomId: roomA._id })) === before + 1,
  );
  const other = await a102.send(A, { body: 'Bags loaded', clientId: cid });
  check(
    'another person with the same clientId is a separate message',
    other.status === 201 && other.json?.message?.id !== first.json?.message?.id,
  );
  const raced = await Promise.all(
    [1, 2, 3, 4].map(() => a101.send(A, { body: 'Race', clientId: 'race-test-0001' })),
  );
  check(
    'four simultaneous sends of one clientId -> exactly one row',
    (await Message.countDocuments({ roomId: roomA._id, clientId: 'race-test-0001' })) === 1,
    raced.map((x) => x.status).join(','),
  );
  check(
    'and every response carries the same message id',
    new Set(raced.map((x) => x.json?.message?.id)).size === 1,
  );

  // ---- 7. pagination ---------------------------------------------------------------------------
  section('7. History and pagination (75 messages in room C)');
  const docs = [];
  for (let i = 1; i <= 75; i += 1) {
    docs.push({
      _id: new mongoose.Types.ObjectId(), // generated in order, so ids grow with i
      roomId: roomC._id,
      senderId: i % 15 === 0 ? u.EMP101._id : u.EMP102._id, // 5 of 75 are Arun's own
      type: 'TEXT',
      body: `msg ${i}`,
      createdAt: new Date(Date.now() - (76 - i) * 1000),
    });
  }
  await Message.insertMany(docs);

  const p1 = await a101.list(C);
  const ids1 = p1.json?.messages?.map((x) => x.id) ?? [];
  check(
    'first page: newest 30, hasMore:true',
    p1.status === 200 && ids1.length === 30 && p1.json.hasMore === true,
  );
  check(
    'page is oldest-first and ends at the newest message',
    p1.json?.messages?.[29]?.body === 'msg 75' && p1.json.messages[0].body === 'msg 46',
  );
  const p2 = await a101.list(C, `?before=${ids1[0]}`);
  const ids2 = p2.json?.messages?.map((x) => x.id) ?? [];
  check('older page: 30 more, hasMore:true', ids2.length === 30 && p2.json.hasMore === true);
  check(
    'older page ends right before the first page (no gap)',
    p2.json?.messages?.[29]?.body === 'msg 45' && p2.json.messages[0].body === 'msg 16',
  );
  const p3 = await a101.list(C, `?before=${ids2[0]}`);
  const ids3 = p3.json?.messages?.map((x) => x.id) ?? [];
  check('last page: 15 messages, hasMore:false', ids3.length === 15 && p3.json.hasMore === false);
  check(
    'no duplicates across pages, all 75 reachable',
    new Set([...ids1, ...ids2, ...ids3]).size === 75,
  );
  check(
    'custom limit works (limit=5)',
    (await a101.list(C, '?limit=5')).json?.messages?.length === 5,
  );
  check('limit=51 -> 400', (await a101.list(C, '?limit=51')).status === 400);
  check(
    'before + after together -> 400',
    (await a101.list(C, `?before=${ids1[0]}&after=${ids1[0]}`)).status === 400,
  );
  check('malformed cursor -> 400', (await a101.list(C, '?before=xyz')).status === 400);

  const cu = await a101.list(C, `?after=${ids1[24]}&limit=50`); // catch-up after message 70
  check(
    'catch-up (after=<id>) returns only newer messages, oldest first',
    cu.json?.messages?.map((x) => x.body).join() === 'msg 71,msg 72,msg 73,msg 74,msg 75' &&
      cu.json.hasMore === false,
    cu.json?.messages?.map((x) => x.body).join(),
  );
  const cu2 = await a101.list(C, `?after=${ids1[24]}&limit=2`);
  check(
    'catch-up reports hasMore when there is more',
    cu2.json?.messages?.length === 2 && cu2.json.hasMore === true,
  );
  check(
    'catch-up after the newest message is empty',
    (await a101.list(C, `?after=${ids1[29]}`)).json?.messages?.length === 0,
  );

  // ---- 8. unread counters ---------------------------------------------------------------------
  section('8. Unread counters and read pointer');
  const unreadOf = async (client, roomId) => {
    const res = await client.rooms('?status=ACTIVE&limit=100');
    return res.json?.rooms?.find((x) => x.id === roomId)?.unread;
  };
  check(
    'Arun: 70 unread in room C (his own 5 never count)',
    (await unreadOf(a101, C)) === 70,
    await unreadOf(a101, C),
  );
  check(
    "Bala: 5 unread in room C (only Arun's are from others)",
    (await unreadOf(a102, C)) === 5,
    await unreadOf(a102, C),
  );
  r = await a101.read(C, { lastMessageId: ids1[0] }); // message 46
  const expected46 = docs
    .slice(46)
    .filter((d) => String(d.senderId) !== String(u.EMP101._id)).length;
  check(
    'mark read at message 46 -> unread drops to the rest',
    r.status === 200 && r.json?.unread === expected46,
    `${r.json?.unread} vs ${expected46}`,
  );
  r = await a101.read(C, { lastMessageId: ids2[0] }); // message 16: OLDER
  check('read pointer never moves backward', r.json?.unread === expected46, r.json?.unread);
  check('room list shows the same number', (await unreadOf(a101, C)) === expected46);
  r = await a101.read(C, {});
  check(
    'read with no body = up to the newest -> 0 unread',
    r.status === 200 && r.json?.unread === 0,
    r.json?.unread,
  );
  check(
    'read with a malformed id -> 400',
    (await a101.read(C, { lastMessageId: 'nope' })).status === 400,
  );
  check(
    'read with a message from ANOTHER room -> 404',
    (await a101.read(C, { lastMessageId: String(first.json.message.id) })).status === 404,
  );
  check(
    'read with an unknown field -> 400',
    (await a101.read(C, { everything: true })).status === 400,
  );
  await a102.send(C, { body: 'New update from Bala' });
  check(
    'a new message from someone else -> Arun has 1 unread',
    (await unreadOf(a101, C)) === 1,
    await unreadOf(a101, C),
  );
  check(
    "...and the sender's own message did not add to HIS count (still 5)",
    (await unreadOf(a102, C)) === 5,
    await unreadOf(a102, C),
  );
  check(
    'manager who never opened the room sees every message as unread',
    (await unreadOf(m, C)) === 76,
    await unreadOf(m, C),
  );
  const reads = await RoomRead.countDocuments({ roomId: roomC._id, userId: u.EMP101._id });
  check('exactly one roomReads row per person per room', reads === 1, reads);
  const parallel = await Promise.all([1, 2, 3, 4].map(() => a102.read(A, {})));
  check(
    'four simultaneous first-time reads all succeed',
    parallel.every((x) => x.status === 200),
    parallel.map((x) => x.status).join(),
  );
  check(
    '...and still only one row',
    (await RoomRead.countDocuments({ roomId: roomA._id, userId: u.EMP102._id })) === 1,
  );

  // ---- 9. rate limit ---------------------------------------------------------------------------
  section('9. Rate limit (30 messages per minute per person per room)');
  let statuses = [];
  for (let i = 1; i <= 31; i += 1)
    statuses.push((await a102.send(D, { body: `burst ${i}` })).status);
  check(
    'first 30 accepted',
    statuses.slice(0, 30).every((s) => s === 201),
    statuses.join(),
  );
  r = await a102.send(D, { body: 'burst 32' });
  check('31st+ -> 429', statuses[30] === 429 && r.status === 429, `${statuses[30]}/${r.status}`);
  check('429 carries Retry-After', Number(r.headers.get('retry-after')) > 0);
  check(
    'the limit is per room (Bala can still post in room A)',
    (await a102.send(A, { body: 'still fine here' })).status === 201,
  );
  check(
    'only 30 were saved in room D',
    (await Message.countDocuments({ roomId: roomD._id })) === 30,
  );

  // ---- 10. losing access -----------------------------------------------------------------------
  section('10. Removed staff lose the chat immediately');
  await RoomMember.updateOne(
    { roomId: roomA._id, userId: u.EMP102._id },
    { $set: { removedAt: new Date() } },
  );
  check('removed staff GET -> 404', (await a102.list(A)).status === 404);
  check('removed staff POST -> 404', (await a102.send(A, { body: 'still here?' })).status === 404);
  check(
    'the room is gone from their room list',
    (await a102.rooms('?status=ACTIVE&limit=100')).json?.rooms?.every((x) => x.id !== A),
  );
  await RoomMember.updateOne(
    { roomId: roomA._id, userId: u.EMP102._id },
    { $set: { removedAt: null } },
  );

  // ---- 11. live delivery (Pusher) --------------------------------------------------------------
  section('11. Live delivery (Pusher)');
  if (!KEY || !CLUSTER) {
    console.log('  (skipped: PUSHER keys not set in .env.local)');
  } else {
    const arun = liveClient('Arun', s101.jar);
    const bala = liveClient('Bala', s102.jar);
    const charan = liveClient('Charan', s103.jar);
    const boss = liveClient('Manager', mgr.jar);
    for (const live of [arun, bala, charan, boss]) {
      check(`${live.label} connects`, Boolean(await connected(live)));
    }
    const room = `private-room-${A}`;
    const userCh = (user) => `private-user-${user._id}`;
    check('Arun subscribes to room A', (await subscribe(arun, room)).ok);
    check('Arun subscribes to his user channel', (await subscribe(arun, userCh(u.EMP101))).ok);
    check('Bala subscribes to room A', (await subscribe(bala, room)).ok);
    check('Bala subscribes to his user channel', (await subscribe(bala, userCh(u.EMP102))).ok);
    check('Charan (unassigned) is REFUSED room A', !(await subscribe(charan, room)).ok);
    check(
      'Charan subscribes to his own user channel',
      (await subscribe(charan, userCh(u.EMP103))).ok,
    );
    check('manager subscribes to private-monitor', (await subscribe(boss, 'private-monitor')).ok);
    check('manager subscribes to room A', (await subscribe(boss, room)).ok);

    const sent = await a102.send(A, { body: 'Live test from Bala', clientId: 'live-test-0001' });
    const text = (d) => d.message?.body === 'Live test from Bala';
    const id = sent.json?.message?.id;
    check("Bala's POST succeeded", sent.status === 201, sent.status);
    const onRoom = await got(arun, room, text);
    check('Arun receives message:new on the room channel', Boolean(onRoom));
    check(
      'payload has id, sender name, role, body and time',
      onRoom?.data?.message?.id === id &&
        onRoom.data.message.sender.name === u.EMP102.name &&
        onRoom.data.message.sender.role === 'STAFF' &&
        Boolean(onRoom.data.message.createdAt) &&
        onRoom.data.roomId === A,
    );
    check(
      'Bala (sender) also gets the room event (the browser dedupes by id)',
      Boolean(await got(bala, room, text)),
    );
    check('manager receives it on the room channel', Boolean(await got(boss, room, text)));
    check(
      'manager receives it on private-monitor',
      Boolean(await got(boss, 'private-monitor', text)),
    );
    check(
      'Arun receives it on his own user channel (sidebar badge)',
      Boolean(await got(arun, userCh(u.EMP101), text)),
    );
    await sleep(1500);
    check(
      'Bala does NOT get it on his own user channel (he sent it)',
      countOn(bala, userCh(u.EMP102), text) === 0,
    );
    check(
      'Charan (not assigned) received nothing anywhere',
      charan.events.length === 0,
      JSON.stringify(charan.events.map((e) => e.channel)),
    );
    check(
      'each channel delivered it exactly once',
      countOn(arun, room, text) === 1 && countOn(boss, 'private-monitor', text) === 1,
    );

    // A retry of the same message must not publish again.
    const preEvents = countOn(arun, room, text);
    await a102.send(A, { body: 'Live test from Bala', clientId: 'live-test-0001' });
    await sleep(1500);
    check('a retried send publishes nothing new', countOn(arun, room, text) === preEvents);

    // Archive-style access loss: remove Bala, then his send is refused and nobody hears anything.
    await RoomMember.updateOne(
      { roomId: roomA._id, userId: u.EMP102._id },
      { $set: { removedAt: new Date() } },
    );
    const refused = await a102.send(A, { body: 'Should never arrive' });
    await sleep(1500);
    check(
      'removed staff cannot send, and nothing is published',
      refused.status === 404 &&
        countOn(arun, room, (d) => d.message?.body === 'Should never arrive') === 0,
    );
    await RoomMember.updateOne(
      { roomId: roomA._id, userId: u.EMP102._id },
      { $set: { removedAt: null } },
    );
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
