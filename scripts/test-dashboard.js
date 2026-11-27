import Pusher from 'pusher-js';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  FlightRoom,
  Notification,
  RoomChecklistItem,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { isDelayed, minutesToDeparture } from '../src/lib/monitor.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-09-01';
const KEY = process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY;
const CLUSTER = process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIN = 60 * 1000;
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
  const rooms = await FlightRoom.find({ flightNumber: /^ZT13/ });
  const ids = rooms.map((r) => r._id);
  await Notification.deleteMany({ 'payload.roomId': { $in: ids.map(String) } });
  await RoomChecklistItem.deleteMany({ roomId: { $in: ids } });
  await RoomMember.deleteMany({ roomId: { $in: ids } });
  await FlightRoom.deleteMany({ _id: { $in: ids } });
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
  section('0. Pure delay rule');
  const soon = new Date(Date.now() + 30 * MIN);
  check('30 min out, 1/4 done -> delayed', isDelayed({ scheduledDeparture: soon, done: 1, total: 4 }));
  check('30 min out, 3/4 done (exactly 75%) -> not delayed', !isDelayed({ scheduledDeparture: soon, done: 3, total: 4 }));
  check('30 min out, all done -> not delayed', !isDelayed({ scheduledDeparture: soon, done: 4, total: 4 }));
  check('5 h out, nothing done -> not delayed', !isDelayed({ scheduledDeparture: new Date(Date.now() + 300 * MIN), done: 0, total: 4 }));
  check('already past departure, 0/4 -> delayed', isDelayed({ scheduledDeparture: new Date(Date.now() - 20 * MIN), done: 0, total: 4 }));
  check('room without checklist items is never flagged', !isDelayed({ scheduledDeparture: soon, done: 0, total: 0 }));
  check('minutesToDeparture rounds to minutes', minutesToDeparture(new Date(Date.now() + 30 * MIN)) === 30);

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

  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const s103 = await loginAs('EMP103');

  const summary = (jar, qs = `?date=${DATE}`) => call(`/api/dashboard/summary${qs}`, { jar });
  const board = (jar) => call('/api/monitoring/active', { jar });
  const notes = (jar, qs = '') => call(`/api/notifications${qs}`, { jar });
  const markRead = (jar, body) => call('/api/notifications/read', { method: 'POST', jar, body });

  section('1. Who can see what');
  check('summary without login -> 401', (await summary(undefined)).status === 401);
  check('monitoring without login -> 401', (await board(undefined)).status === 401);
  check('notifications without login -> 401', (await notes(undefined)).status === 401);
  check('mark read without login -> 401', (await markRead(undefined, {})).status === 401);
  check('staff summary -> 403', (await summary(s101.jar)).status === 403);
  check('staff monitoring -> 403', (await board(s101.jar)).status === 403);
  check('manager summary -> 200', (await summary(mgr.jar)).status === 200);
  check('supervisor summary -> 200', (await summary(sup.jar)).status === 200);
  check('manager monitoring -> 200', (await board(mgr.jar)).status === 200);
  check('supervisor monitoring -> 200', (await board(sup.jar)).status === 200);
  check('staff can read their own notifications -> 200', (await notes(s101.jar)).status === 200);
  check('malformed date -> 400', (await summary(mgr.jar, '?date=abc')).status === 400);
  check('impossible date -> 400', (await summary(mgr.jar, '?date=2099-13-45')).status === 400);

  section('2. Summary and live board numbers');
  const base = (await summary(mgr.jar)).json?.summary;
  check('summary has the five numbers', ['flightsToday', 'active', 'archived', 'pendingOperations', 'delayed'].every((k) => typeof base?.[k] === 'number'), JSON.stringify(base));

  const now = Date.now();
  const mkRoom = (flightNumber, departMinutes, extra = {}) =>
    FlightRoom.create({
      flightNumber,
      flightDate: DATE,
      origin: 'CJB',
      destination: 'DXB',
      scheduledDeparture: new Date(now + departMinutes * MIN),
      createdBy: u.EMP001._id,
      ...extra,
    });
  const roomA = await mkRoom('ZT13A', 30);
  const roomB = await mkRoom('ZT13B', 300);
  const roomC = await mkRoom('ZT13C', 30);
  const roomD = await mkRoom('ZT13D', 30);
  await mkRoom('ZT13E', 30, { status: ROOM_STATUS.ARCHIVED, archivedAt: new Date(), archivedBy: u.EMP001._id });
  await mkRoom('ZT13F', 30, { deletedAt: new Date() });
  const roomG = await mkRoom('ZT13G', -20);
  const [A, B] = [String(roomA._id), String(roomB._id)];

  const itemsOf = {};
  for (const room of [roomA, roomB, roomC, roomD, roomG]) {
    const docs = await RoomChecklistItem.insertMany(
      [1, 2, 3, 4].map((n) => ({ roomId: room._id, label: `Op${n}`, sortOrder: n })),
    );
    itemsOf[String(room._id)] = docs;
  }
  const tick = async (room, index, by = u.EMP101) => {
    await sleep(30);
    await RoomChecklistItem.updateOne(
      { _id: itemsOf[String(room._id)][index]._id },
      { $set: { status: 'DONE', completedBy: by._id, completedAt: new Date() } },
    );
  };
  await tick(roomA, 0);
  for (const i of [0, 1, 2, 3]) await tick(roomC, i);
  for (const i of [0, 1, 2]) await tick(roomD, i);

  const after = (await summary(mgr.jar)).json?.summary;
  check('flights today +6 (archived counts, soft-deleted does not)', after?.flightsToday === base.flightsToday + 6, `${base?.flightsToday} -> ${after?.flightsToday}`);
  check('archived +1', after?.archived === base.archived + 1, `${base?.archived} -> ${after?.archived}`);
  check('active +5 (archived and deleted are not active)', after?.active === base.active + 5, `${base?.active} -> ${after?.active}`);
  check('pending operations +12', after?.pendingOperations === base.pendingOperations + 12, `${base?.pendingOperations} -> ${after?.pendingOperations}`);
  check('delay risk +2 (ZT13A and the overdue ZT13G)', after?.delayed === base.delayed + 2, `${base?.delayed} -> ${after?.delayed}`);

  const boardRes = await board(sup.jar);
  const rooms = boardRes.json?.rooms ?? [];
  const mine = Object.fromEntries(rooms.filter((r) => /^ZT13/.test(r.room.flightNumber)).map((r) => [r.room.flightNumber, r]));
  check('board lists the 5 active test rooms only', Object.keys(mine).sort().join() === 'ZT13A,ZT13B,ZT13C,ZT13D,ZT13G', Object.keys(mine).join());
  check('board exposes the delay rule', boardRes.json?.delayRule?.windowMinutes === 60 && boardRes.json.delayRule.minProgressPct === 75);
  check('ZT13A: 1/4 done, 3 pending names, delayed', mine.ZT13A?.checklist?.done === 1 && mine.ZT13A.pendingLabels.join() === 'Op2,Op3,Op4' && mine.ZT13A.delayed === true, JSON.stringify(mine.ZT13A?.checklist));
  check('ZT13A: last update names who and what', mine.ZT13A?.lastUpdate?.kind === 'completed' && mine.ZT13A.lastUpdate.label === 'Op1' && mine.ZT13A.lastUpdate.by?.name === u.EMP101.name && Boolean(mine.ZT13A.lastUpdate.at), JSON.stringify(mine.ZT13A?.lastUpdate));
  check('ZT13B: nothing done, far from departure -> not delayed, no last update', mine.ZT13B?.delayed === false && mine.ZT13B.lastUpdate === null && mine.ZT13B.checklist.pending === 4);
  check('ZT13C: all done -> not delayed, nothing pending', mine.ZT13C?.delayed === false && mine.ZT13C.pendingLabels.length === 0 && mine.ZT13C.checklist.done === 4);
  check('ZT13D: 3/4 (75%) -> not delayed', mine.ZT13D?.delayed === false && mine.ZT13D.lastUpdate?.label === 'Op3');
  check('ZT13G: overdue -> delayed with negative minutes', mine.ZT13G?.delayed === true && mine.ZT13G.minutesToDeparture <= -19 && mine.ZT13G.minutesToDeparture >= -21, mine.ZT13G?.minutesToDeparture);
  check('ZT13B minutes to departure is about 300', Math.abs(mine.ZT13B?.minutesToDeparture - 300) <= 1);
  const order = rooms.map((r) => r.room.flightNumber).filter((n) => /^ZT13/.test(n));
  check('board is ordered by departure time', order.join() === 'ZT13G,ZT13A,ZT13C,ZT13D,ZT13B', order.join());
  check('response has no raw ids of users or password data', !/passwordHash|__v/.test(JSON.stringify(rooms)));

  section('3. A manager undo shows as a reset');
  let r = await call(`/api/rooms/${A}/checklist/${itemsOf[A][0]._id}/undo`, { method: 'POST', jar: mgr.jar, body: { reason: 'ticked by mistake' } });
  check('undo -> 200', r.status === 200, r.status);
  const afterUndo = (await board(mgr.jar)).json?.rooms?.find((x) => x.room.flightNumber === 'ZT13A');
  check('ZT13A back to 0/4, all four pending', afterUndo?.checklist?.done === 0 && afterUndo.pendingLabels.length === 4);
  check('last update is now a reset of Op1', afterUndo?.lastUpdate?.kind === 'reset' && afterUndo.lastUpdate.label === 'Op1' && afterUndo.lastUpdate.by === null, JSON.stringify(afterUndo?.lastUpdate));

  section('4. Notifications (REST)');
  const unreadOf = async (jar) => (await notes(jar)).json?.unread;
  const u0 = await unreadOf(s101.jar);
  r = await call(`/api/rooms/${B}/members`, { method: 'POST', jar: mgr.jar, body: { userIds: [String(u.EMP101._id)] } });
  check('manager assigns Arun to ZT13B', r.status === 201, r.status);
  const list = await notes(s101.jar);
  const first = list.json?.notifications?.[0];
  check('Arun has one more unread', list.json?.unread === u0 + 1, `${u0} -> ${list.json?.unread}`);
  check('newest first: ROOM_ASSIGNED for ZT13B, unread, with room details', first?.type === 'ROOM_ASSIGNED' && first.payload?.flightNumber === 'ZT13B' && first.payload.roomId === B && first.readAt === null && first.payload.assignedBy === u.EMP001.name, JSON.stringify(first));
  check('response never carries user ids or internals', !('userId' in (first ?? {})) && !('__v' in (first ?? {})));
  check("Charan does not see Arun's notification", !(await notes(s103.jar)).json?.notifications?.some((n) => n.payload?.flightNumber === 'ZT13B'));
  check('?unread=1 returns only unread items', (await notes(s101.jar, '?unread=1')).json?.notifications?.every((n) => n.readAt === null));
  check('limit=1 returns one item', (await notes(s101.jar, '?limit=1')).json?.notifications?.length === 1);
  check('limit=0 -> 400', (await notes(s101.jar, '?limit=0')).status === 400);
  check('limit=51 -> 400', (await notes(s101.jar, '?limit=51')).status === 400);

  r = await markRead(s102.jar, { ids: [first.id] });
  check("Bala cannot mark Arun's notification read (his own count is returned, Arun's is unchanged)", r.status === 200 && (await unreadOf(s101.jar)) === u0 + 1, r.status);
  check('empty ids -> 400', (await markRead(s101.jar, { ids: [] })).status === 400);
  check('malformed id -> 400', (await markRead(s101.jar, { ids: ['nope'] })).status === 400);
  check('unknown field -> 400', (await markRead(s101.jar, { all: true })).status === 400);
  r = await markRead(s101.jar, { ids: [first.id] });
  check('Arun marks it read -> unread drops by one', r.status === 200 && r.json?.unread === u0, JSON.stringify(r.json));
  check('item now has readAt', (await notes(s101.jar)).json?.notifications?.find((n) => n.id === first.id)?.readAt !== null);

  r = await call(`/api/rooms/${B}/members/${u.EMP101._id}`, { method: 'DELETE', jar: mgr.jar });
  check('manager removes Arun from ZT13B', r.status === 200, r.status);
  const removed = (await notes(s101.jar)).json?.notifications?.[0];
  check('ROOM_REMOVED notification arrives, newest first', removed?.type === 'ROOM_REMOVED' && removed.payload?.flightNumber === 'ZT13B' && removed.payload.removedBy === u.EMP001.name, JSON.stringify(removed));
  r = await markRead(s101.jar, {});
  check('mark all read (no body) -> unread 0', r.status === 200 && r.json?.unread === 0, JSON.stringify(r.json));
  check("marking Arun's notifications did not touch Bala's", (await unreadOf(s102.jar)) === (await Notification.countDocuments({ userId: u.EMP102._id, readAt: null })));

  section('5. Live updates (Pusher)');
  if (!KEY || !CLUSTER) {
    console.log('  (skipped: PUSHER keys not set in .env.local)');
    return;
  }
  const boss = liveClient('Manager', mgr.jar);
  const arun = liveClient('Arun', s101.jar);
  const charan = liveClient('Charan', s103.jar);
  for (const live of [boss, arun, charan]) check(`${live.label} connects`, Boolean(await connected(live)));
  check('manager subscribes to private-monitor', (await subscribe(boss, 'private-monitor')).ok);
  check('Charan (staff) is REFUSED private-monitor', !(await subscribe(charan, 'private-monitor')).ok);
  const arunChannel = `private-user-${u.EMP101._id}`;
  check('Arun subscribes to his user channel', (await subscribe(arun, arunChannel)).ok);

  r = await call(`/api/rooms/${A}/members`, { method: 'POST', jar: mgr.jar, body: { userIds: [String(u.EMP101._id)] } });
  check('manager assigns Arun to ZT13A', r.status === 201, r.status);
  const live = await got(arun, arunChannel, 'notification:new', (d) => d.notification?.payload?.flightNumber === 'ZT13A');
  check('Arun hears notification:new on his own channel', Boolean(live));
  check('payload is small and has the text fields only', live?.data?.notification?.type === 'ROOM_ASSIGNED' && !('userId' in live.data.notification));

  const op2 = itemsOf[A][1]._id;
  r = await call(`/api/rooms/${A}/checklist/${op2}/complete`, { method: 'POST', jar: s101.jar });
  check('Arun ticks Op2 in ZT13A', r.status === 200, r.status);
  const doneNow = await RoomChecklistItem.countDocuments({ roomId: roomA._id, status: 'DONE' });
  const tickEvent = await got(boss, 'private-monitor', 'checklist:updated', (d) => d.roomId === A && d.item?.label === 'Op2');
  check('manager board channel receives the tick', Boolean(tickEvent));
  check('event carries counts, item, who and when', tickEvent?.data?.summary?.done === doneNow && tickEvent.data.kind === 'completed' && tickEvent.data.actor?.name === u.EMP101.name && Boolean(tickEvent.data.at), JSON.stringify(tickEvent?.data?.summary));
  check('Charan received nothing', charan.events.length === 0, JSON.stringify(charan.events.map((e) => e.channel)));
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
