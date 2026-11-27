/**
 * Phase 9 check: room checklist operations (tick / undo), over REST.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:checklist
 *
 * Creates temporary rooms (flight numbers ZT9A, ZT9B on 2099-05-01) with their own checklist
 * items and removes them afterwards.
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  AuditLog,
  FlightRoom,
  RateLimit,
  RoomChecklistItem,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-05-01';
const DEPARTURE = new Date('2099-05-01T12:00:00.000Z');
const ghostId = String(new mongoose.Types.ObjectId());

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT9/ });
  const roomIds = rooms.map((r) => r._id);
  const items = await RoomChecklistItem.find({ roomId: { $in: roomIds } }).select('_id');
  await AuditLog.deleteMany({ entity: 'RoomChecklistItem', entityId: { $in: items.map((i) => i._id) } });
  await RoomChecklistItem.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

const api = (jar) => ({
  list: (roomId) => call(`/api/rooms/${roomId}/checklist`, { jar }),
  complete: (roomId, itemId) =>
    call(`/api/rooms/${roomId}/checklist/${itemId}/complete`, { method: 'POST', jar }),
  undo: (roomId, itemId, body) =>
    call(`/api/rooms/${roomId}/checklist/${itemId}/undo`, { method: 'POST', jar, body }),
  room: (roomId) => call(`/api/rooms/${roomId}`, { jar }),
  rooms: (qs = '') => call(`/api/rooms${qs}`, { jar }),
});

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
        label: `ZT9 item ${i + 1}`,
        sortOrder: i + 1,
        status: 'PENDING',
      })),
    );
  const assign = (room, user) =>
    RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id });

  const roomA = await mkRoom('ZT9A');
  const archived = await mkRoom('ZT9B', {
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: u.EMP001._id,
  });
  const itemsA = await mkItems(roomA._id, 10);
  const itemsB = await mkItems(archived._id, 2);
  await assign(roomA, u.EMP101);
  await assign(roomA, u.EMP102); // EMP103 is deliberately NOT assigned
  await assign(archived, u.EMP101);

  const A = String(roomA._id);
  const B = String(archived._id);
  const item = (n) => String(itemsA[n - 1]._id);
  const itemB = String(itemsB[0]._id);
  const dbItem = (id) => RoomChecklistItem.findById(id);
  const audits = (action, id) => AuditLog.countDocuments({ action, entityId: id });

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

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  check('GET checklist -> 401', (await anon.list(A)).status === 401);
  check('POST complete -> 401', (await anon.complete(A, item(1))).status === 401);
  check('POST undo -> 401', (await anon.undo(A, item(1), { reason: 'testing' })).status === 401);

  // ---- 2. who can see the checklist -------------------------------------------
  section('2. Read the checklist');
  let r = await a101.list(A);
  check('assigned staff GET -> 200', r.status === 200, r.status);
  check(
    'returns all 10 items in order, all PENDING with nobody recorded',
    r.json?.items?.length === 10 &&
      r.json.items.every((i, n) => i.label === `ZT9 item ${n + 1}` && i.status === 'PENDING') &&
      r.json.items.every((i) => i.completedBy === null && i.completedAt === null),
    r.json?.items?.length,
  );
  check(
    'summary is {total:10, done:0, pending:10}',
    JSON.stringify(r.json?.summary) === JSON.stringify({ total: 10, done: 0, pending: 10 }),
    JSON.stringify(r.json?.summary),
  );
  check('no internal fields (roomId, _id, __v)', !/roomId|"_id"|__v/.test(JSON.stringify(r.json)));
  check('manager GET -> 200', (await m.list(A)).status === 200);
  check('supervisor GET -> 200', (await sp.list(A)).status === 200);
  check('unassigned staff GET -> 404', (await a103.list(A)).status === 404);
  check('staff cannot read an ARCHIVED room checklist -> 404', (await a101.list(B)).status === 404);
  check('manager can read an archived room checklist -> 200', (await m.list(B)).status === 200);
  check('unknown room -> 404', (await m.list(ghostId)).status === 404);
  check('malformed room id -> 404', (await m.list('not-an-id')).status === 404);

  // ---- 3. complete -------------------------------------------------------------
  section('3. Tick an item');
  check('unassigned staff cannot tick -> 404', (await a103.complete(A, item(1))).status === 404);
  check('...and the item is untouched', (await dbItem(item(1))).status === 'PENDING');
  check('malformed item id -> 404', (await a101.complete(A, 'nope')).status === 404);
  check('unknown item id -> 404', (await a101.complete(A, ghostId)).status === 404);
  r = await a101.complete(A, itemB);
  check('an item of ANOTHER room cannot be ticked through this room -> 404', r.status === 404, r.status);

  const t0 = Date.now();
  r = await a101.complete(A, item(1));
  check('assigned staff ticks item 1 -> 200', r.status === 200, `${r.status} ${r.json?.error?.message}`);
  check(
    'response: DONE, changed:true, name + employee ID of who did it',
    r.json?.changed === true &&
      r.json.item.status === 'DONE' &&
      r.json.item.completedBy?.employeeId === 'EMP101' &&
      r.json.item.completedBy?.name === u.EMP101.name,
    JSON.stringify(r.json),
  );
  const done1 = await dbItem(item(1));
  check(
    'database: DONE, completedBy EMP101, completedAt is now',
    done1.status === 'DONE' &&
      String(done1.completedBy) === String(u.EMP101._id) &&
      Math.abs(done1.completedAt.getTime() - t0) < 60_000,
  );
  const audit = await AuditLog.findOne({ action: 'CHECKLIST_COMPLETED', entityId: item(1) });
  check(
    'CHECKLIST_COMPLETED audit names the actor and the item',
    String(audit?.actorId) === String(u.EMP101._id) &&
      audit?.metadata?.label === 'ZT9 item 1' &&
      audit?.metadata?.flightNumber === 'ZT9A',
    JSON.stringify(audit?.metadata),
  );

  r = await a101.complete(A, item(1));
  check(
    'ticking again (same person) -> 200, changed:false, same record',
    r.status === 200 &&
      r.json?.changed === false &&
      new Date(r.json.item.completedAt).getTime() === done1.completedAt.getTime(),
    JSON.stringify(r.json),
  );
  r = await a102.complete(A, item(1));
  check(
    'someone else ticking it later -> changed:false, the FIRST person stays on record',
    r.status === 200 && r.json?.changed === false && r.json.item.completedBy?.employeeId === 'EMP101',
    JSON.stringify(r.json?.item?.completedBy),
  );
  check('only ONE audit entry for item 1', (await audits('CHECKLIST_COMPLETED', item(1))) === 1);

  r = await sp.complete(A, item(2));
  check(
    'supervisor can tick -> 200 changed:true',
    r.status === 200 && r.json?.changed === true && r.json.item.completedBy?.employeeId === 'EMP002',
    r.status,
  );
  r = await m.complete(A, item(3));
  check(
    'manager can tick -> 200 changed:true',
    r.status === 200 && r.json?.changed === true && r.json.item.completedBy?.employeeId === 'EMP001',
    r.status,
  );
  r = await a101.list(A);
  check(
    'GET now shows 3 done with names, in order',
    r.json?.summary?.done === 3 &&
      r.json.items[0].completedBy?.employeeId === 'EMP101' &&
      r.json.items[1].completedBy?.employeeId === 'EMP002' &&
      r.json.items[2].completedBy?.employeeId === 'EMP001' &&
      r.json.items[3].status === 'PENDING',
    JSON.stringify(r.json?.summary),
  );
  r = await m.room(A);
  check(
    'room detail summary agrees (3 done, 7 pending)',
    r.json?.checklist?.done === 3 && r.json?.checklist?.pending === 7,
    JSON.stringify(r.json?.checklist),
  );
  r = await m.rooms(`?date=${DATE}&limit=100`);
  check(
    'room list progress agrees (3/10)',
    r.json?.rooms?.find((x) => x.flightNumber === 'ZT9A')?.checklist?.done === 3,
  );

  section('4. Rooms where ticking is not allowed');
  await RoomMember.updateOne(
    { roomId: A, userId: u.EMP102._id },
    { $set: { removedAt: new Date() } },
  );
  r = await a102.complete(A, item(4));
  check('staff removed from the room cannot tick -> 404', r.status === 404, r.status);
  check('...and item 4 is still pending', (await dbItem(item(4))).status === 'PENDING');
  await RoomMember.updateOne({ roomId: A, userId: u.EMP102._id }, { $set: { removedAt: null } });

  r = await m.complete(B, itemB);
  check('archived room: manager tick -> 409', r.status === 409, r.status);
  r = await a101.complete(B, itemB);
  check('archived room: assigned staff tick -> 404', r.status === 404, r.status);
  check('...and the archived item is untouched', (await dbItem(itemB)).status === 'PENDING');

  // ---- 5. undo -----------------------------------------------------------------
  section('5. Undo (manager only)');
  r = await a101.undo(A, item(1), { reason: 'ticked by mistake' });
  check('staff undo -> 403', r.status === 403, r.status);
  r = await sp.undo(A, item(1), { reason: 'ticked by mistake' });
  check('supervisor undo -> 403', r.status === 403, r.status);
  check('...item 1 is still DONE', (await dbItem(item(1))).status === 'DONE');

  const bad = async (name, body) => {
    const res = await m.undo(A, item(1), body);
    check(`${name} -> 400`, res.status === 400, `${res.status} ${res.json?.error?.message}`);
  };
  r = await call(`/api/rooms/${A}/checklist/${item(1)}/undo`, { method: 'POST', jar: mgr.jar });
  check('no body -> 400', r.status === 400, r.status);
  await bad('empty reason', { reason: '' });
  await bad('reason too short', { reason: 'ab' });
  await bad('reason is not text', { reason: 12345 });
  await bad('reason over 300 characters', { reason: 'x'.repeat(301) });
  await bad('missing reason', {});
  await bad('unknown field', { reason: 'valid reason', status: 'PENDING' });
  check('...item 1 is still DONE after every rejected undo', (await dbItem(item(1))).status === 'DONE');

  r = await m.undo(A, item(5), { reason: 'not even completed' });
  check('undo of a PENDING item -> 409', r.status === 409, r.status);
  r = await m.undo(A, ghostId, { reason: 'does not exist' });
  check('undo of an unknown item -> 404', r.status === 404, r.status);
  r = await m.undo(A, 'nope', { reason: 'does not exist' });
  check('undo with a malformed item id -> 404', r.status === 404, r.status);
  r = await m.undo(A, itemB, { reason: 'wrong room entirely' });
  check('undo of another room item -> 404', r.status === 404, r.status);

  r = await m.undo(A, item(1), { reason: '  Ticked by mistake  ' });
  check('manager undo with a reason -> 200', r.status === 200, `${r.status} ${r.json?.error?.message}`);
  check(
    'response shows PENDING with nobody recorded',
    r.json?.item?.status === 'PENDING' && r.json.item.completedBy === null && r.json.item.completedAt === null,
    JSON.stringify(r.json?.item),
  );
  const undone = await dbItem(item(1));
  check(
    'database: PENDING, completedBy and completedAt cleared',
    undone.status === 'PENDING' && undone.completedBy === null && undone.completedAt === null,
  );
  const ua = await AuditLog.findOne({ action: 'CHECKLIST_UNDONE', entityId: item(1) });
  check(
    'CHECKLIST_UNDONE audit has the manager, the trimmed reason and who had completed it',
    String(ua?.actorId) === String(u.EMP001._id) &&
      ua?.metadata?.reason === 'Ticked by mistake' &&
      ua?.metadata?.previouslyCompletedBy?.employeeId === 'EMP101' &&
      Boolean(ua?.metadata?.previouslyCompletedAt),
    JSON.stringify(ua?.metadata),
  );
  r = await m.undo(A, item(1), { reason: 'second time' });
  check('undoing it again -> 409 (already pending)', r.status === 409, r.status);
  check('only one CHECKLIST_UNDONE audit', (await audits('CHECKLIST_UNDONE', item(1))) === 1);
  r = await m.undo(B, itemB, { reason: 'archived room' });
  check('archived room undo -> 409', r.status === 409, r.status);

  r = await a102.complete(A, item(1));
  check(
    'after an undo the item can be ticked again by someone else',
    r.status === 200 && r.json?.changed === true && r.json.item.completedBy?.employeeId === 'EMP102',
    JSON.stringify(r.json?.item?.completedBy),
  );
  check(
    '...and the audit trail keeps both completions',
    (await audits('CHECKLIST_COMPLETED', item(1))) === 2,
    await audits('CHECKLIST_COMPLETED', item(1)),
  );

  // ---- 6. concurrency ----------------------------------------------------------
  section('6. Simultaneous taps');
  const tappers = [m, sp, a101, a102];
  const burst = await Promise.all(
    Array.from({ length: 12 }, (_, i) => tappers[i % tappers.length].complete(A, item(6))),
  );
  check('all 12 simultaneous requests answered 200', burst.every((x) => x.status === 200), burst.map((x) => x.status).join());
  const winners = burst.filter((x) => x.json?.changed === true);
  check('exactly ONE of them won (changed:true)', winners.length === 1, winners.length);
  const names = new Set(burst.map((x) => x.json?.item?.completedBy?.employeeId));
  check('everybody was told the same winner', names.size === 1, [...names].join());
  const doc6 = await dbItem(item(6));
  check(
    'database holds a single completion by that winner',
    doc6.status === 'DONE' && [...names][0] === (await User.findById(doc6.completedBy)).employeeId,
  );
  check('exactly ONE audit entry', (await audits('CHECKLIST_COMPLETED', item(6))) === 1, await audits('CHECKLIST_COMPLETED', item(6)));

  const spread = await Promise.all([
    m.complete(A, item(7)),
    sp.complete(A, item(8)),
    a101.complete(A, item(9)),
    a102.complete(A, item(10)),
  ]);
  check(
    'simultaneous ticks on DIFFERENT items all succeed',
    spread.every((x) => x.status === 200 && x.json?.changed === true),
    spread.map((x) => `${x.status}/${x.json?.changed}`).join(),
  );
  r = await m.list(A);
  check(
    'final state: items 1-3 and 6-10 done, 4-5 pending (8/10)',
    r.json?.summary?.done === 8 &&
      r.json.items[3].status === 'PENDING' &&
      r.json.items[4].status === 'PENDING',
    JSON.stringify(r.json?.summary),
  );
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
