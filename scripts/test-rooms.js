/**
 * Phase 6 check: flight room management, over REST.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:rooms
 *
 * Creates temporary rooms (flight numbers ZT6A..ZT6F on 2099-02-01 / 2099-02-02) and one
 * temporary checklist template item, and removes them all afterwards.
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  AuditLog,
  ChecklistTemplate,
  FlightRoom,
  RateLimit,
  RoomChecklistItem,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-02-01';
const DATE2 = '2099-02-02';
const DEPARTURE = '2099-02-01T12:00:00.000Z';
const TEMP_TEMPLATE = 'ZT6 temp item';
const ghostId = String(new mongoose.Types.ObjectId());

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT6/ });
  const ids = rooms.map((r) => r._id);
  await RoomChecklistItem.deleteMany({ roomId: { $in: ids } });
  await RoomMember.deleteMany({ roomId: { $in: ids } });
  await AuditLog.deleteMany({ entity: 'FlightRoom', entityId: { $in: ids } });
  await FlightRoom.deleteMany({ _id: { $in: ids } });
  await ChecklistTemplate.deleteMany({ label: TEMP_TEMPLATE });
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

const api = (jar) => ({
  list: (qs = '') => call(`/api/rooms${qs}`, { jar }),
  create: (body) => call('/api/rooms', { method: 'POST', jar, body }),
  get: (id) => call(`/api/rooms/${id}`, { jar }),
  patch: (id, body) => call(`/api/rooms/${id}`, { method: 'PATCH', jar, body }),
});
const valid = (flightNumber, extra = {}) => ({
  flightNumber,
  flightDate: DATE,
  origin: 'CJB',
  destination: 'DXB',
  scheduledDeparture: DEPARTURE,
  ...extra,
});
const flights = (r) => (r.json?.rooms ?? []).map((x) => x.flightNumber);

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

  const u = {};
  for (const id of ['EMP001', 'EMP002', 'EMP101', 'EMP102']) {
    u[id] = await User.findOne({ employeeId: id });
    if (!u[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  await cleanup();
  await FlightRoom.syncIndexes(); // the 409 test relies on the unique (flightNumber, flightDate) index
  await User.updateMany(
    { employeeId: { $in: Object.keys(u) } },
    { $set: { mustChangePassword: false, isActive: true } },
  );
  const activeTemplates = await ChecklistTemplate.countDocuments({ isActive: true });
  if (activeTemplates === 0) {
    console.error('No active checklist templates. Run:  npm run seed');
    process.exit(1);
  }

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  const anon = api(undefined);
  check('GET /api/rooms -> 401', (await anon.list()).status === 401);
  check('POST /api/rooms -> 401', (await anon.create(valid('ZT6A'))).status === 401);
  check(
    'PATCH /api/rooms/:id -> 401',
    (await anon.patch(ghostId, { origin: 'MAA' })).status === 401,
  );

  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const m = api(mgr.jar);
  const sp = api(sup.jar);
  const st = api(s101.jar);
  const st2 = api(s102.jar);

  // ---- 2. who may create / edit ------------------------------------------------
  section('2. Staff cannot create or edit rooms');
  let r = await st.create(valid('ZT6X'));
  check('staff POST /api/rooms -> 403', r.status === 403, r.status);
  check('...and nothing was created', !(await FlightRoom.exists({ flightNumber: 'ZT6X' })));

  // ---- 3. validation -----------------------------------------------------------
  section('3. Validation');
  const bad = async (name, extra) => {
    const res = await m.create(valid('ZT6A', extra));
    check(`${name} -> 400`, res.status === 400, `${res.status} ${res.json?.error?.message}`);
  };
  r = await m.create({});
  check(
    'empty body -> 400 with field details',
    r.status === 400 && Array.isArray(r.json?.error?.details),
    r.status,
  );
  await bad('flight number with a space', { flightNumber: 'S A849' });
  await bad('flight number too short', { flightNumber: 'A' });
  await bad('flight number with symbols', { flightNumber: 'SA-849' });
  await bad('impossible date (30 Feb)', { flightDate: '2099-02-30' });
  await bad('date in the wrong format', { flightDate: '01/02/2099' });
  await bad('departure not a date', { scheduledDeparture: 'tomorrow' });
  await bad('departure without a time zone', { scheduledDeparture: '2099-02-01T12:00' });
  await bad('origin not an airport code', { origin: 'DXBB1' });
  await bad('origin equals destination', { origin: 'CJB', destination: 'CJB' });
  await bad('unknown field: status', { status: 'ARCHIVED' });
  await bad('unknown field: createdBy', { createdBy: String(u.EMP101._id) });
  await bad('unknown field: deletedAt', { deletedAt: DEPARTURE });
  r = await m.create({ ...valid('ZT6A'), scheduledDeparture: undefined });
  check('missing departure -> 400', r.status === 400, r.status);
  check(
    'none of the rejected requests created a room',
    (await FlightRoom.countDocuments({ flightNumber: /^ZT6/ })) === 0,
  );

  // ---- 4. create + checklist snapshot -----------------------------------------
  section('4. Create room + checklist copy');
  r = await m.create(valid(' zt6a ', { origin: 'cjb', destination: 'dxb' }));
  const roomA = r.json?.room;
  check('manager creates a room -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  check(
    'values are normalised (ZT6A, CJB, DXB)',
    roomA?.flightNumber === 'ZT6A' && roomA?.origin === 'CJB' && roomA?.destination === 'DXB',
  );
  check('room starts ACTIVE', roomA?.status === 'ACTIVE');
  check(
    'response reports the checklist size',
    r.json?.checklistItems === activeTemplates,
    r.json?.checklistItems,
  );
  const itemsA = await RoomChecklistItem.find({ roomId: roomA.id }).sort({ sortOrder: 1 });
  check(
    `room has ${activeTemplates} checklist items (one per active template)`,
    itemsA.length === activeTemplates,
    itemsA.length,
  );
  check(
    'all items start PENDING with no completion data',
    itemsA.every((i) => i.status === 'PENDING' && !i.completedBy && !i.completedAt),
  );
  const templates = await ChecklistTemplate.find({ isActive: true }).sort({ sortOrder: 1 });
  check(
    'labels and order match the template',
    itemsA.map((i) => i.label).join('|') === templates.map((t) => t.label).join('|'),
  );
  check(
    'createdBy is the manager',
    String((await FlightRoom.findById(roomA.id)).createdBy) === String(u.EMP001._id),
  );

  r = await sp.create(valid('ZT6B'));
  const roomB = r.json?.room;
  check(
    'supervisor can create a room too -> 201',
    r.status === 201,
    `${r.status} ${r.json?.error?.message}`,
  );

  // ---- 5. duplicates -----------------------------------------------------------
  section('5. Duplicate flight + date');
  const countOrphans = async () =>
    RoomChecklistItem.countDocuments({
      roomId: { $nin: (await FlightRoom.find().select('_id')).map((x) => x._id) },
    });
  const orphansBefore = await countOrphans();
  r = await m.create(valid('ZT6A'));
  check('same flight, same date -> 409', r.status === 409, r.status);
  check(
    '409 message is clear',
    /ZT6A/.test(r.json?.error?.message ?? '') &&
      /already exists/i.test(r.json?.error?.message ?? ''),
    r.json?.error?.message,
  );
  r = await sp.create(valid('zt6a'));
  check('lower-case duplicate is caught as well -> 409', r.status === 409, r.status);
  check(
    'still exactly one room and one checklist copy',
    (await FlightRoom.countDocuments({ flightNumber: 'ZT6A', flightDate: DATE })) === 1 &&
      (await RoomChecklistItem.countDocuments({ roomId: roomA.id })) === activeTemplates,
  );
  check(
    'the failed attempts left no orphan checklist items behind (transaction rolled back)',
    (await countOrphans()) === orphansBefore,
  );
  r = await m.create(valid('ZT6A', { flightDate: DATE2 }));
  check(
    'same flight on a different date is fine -> 201',
    r.status === 201,
    `${r.status} ${r.json?.error?.message}`,
  );

  // ---- 6. snapshot rule --------------------------------------------------------
  section('6. Template changes only affect future rooms');
  await ChecklistTemplate.create({ label: TEMP_TEMPLATE, sortOrder: 9999, isActive: true });
  r = await m.create(valid('ZT6C'));
  const roomC = r.json?.room;
  check(
    'new room gets the new template item',
    (await RoomChecklistItem.countDocuments({ roomId: roomC.id, label: TEMP_TEMPLATE })) === 1 &&
      r.json?.checklistItems === activeTemplates + 1,
    r.json?.checklistItems,
  );
  check(
    'existing room A did NOT change',
    (await RoomChecklistItem.countDocuments({ roomId: roomA.id })) === activeTemplates &&
      (await RoomChecklistItem.countDocuments({ roomId: roomA.id, label: TEMP_TEMPLATE })) === 0,
  );
  await ChecklistTemplate.updateOne({ label: TEMP_TEMPLATE }, { $set: { isActive: false } });
  r = await m.create(valid('ZT6D'));
  const roomD = r.json?.room;
  check(
    'inactive template items are not copied',
    (await RoomChecklistItem.countDocuments({ roomId: roomD.id })) === activeTemplates,
    r.json?.checklistItems,
  );
  await ChecklistTemplate.deleteMany({ label: TEMP_TEMPLATE });

  // ---- fixtures for list / detail ---------------------------------------------
  const archived = await FlightRoom.create({
    ...valid('ZT6E'),
    scheduledDeparture: new Date(DEPARTURE),
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: u.EMP001._id,
    createdBy: u.EMP001._id,
  });
  const deleted = await FlightRoom.create({
    ...valid('ZT6F'),
    scheduledDeparture: new Date(DEPARTURE),
    createdBy: u.EMP001._id,
    deletedAt: new Date(),
  });
  const assign = (room, user) =>
    RoomMember.create({ roomId: room.id ?? room._id, userId: user._id, assignedBy: u.EMP001._id });
  await assign(roomA, u.EMP101); // active, EMP101 assigned
  await assign(archived, u.EMP101); // archived, EMP101 assigned
  await assign(deleted, u.EMP101); // deleted, EMP101 assigned
  const firstItem = await RoomChecklistItem.findOne({ roomId: roomA.id }).sort({ sortOrder: 1 });
  await RoomChecklistItem.updateOne(
    { _id: firstItem._id },
    { $set: { status: 'DONE', completedBy: u.EMP101._id, completedAt: new Date() } },
  );

  // ---- 7. list -----------------------------------------------------------------
  section('7. List: managers and supervisors');
  for (const [label, a] of [
    ['manager', m],
    ['supervisor', sp],
  ]) {
    r = await a.list(`?date=${DATE}&limit=100`);
    const f = flights(r);
    check(
      `${label} sees active, archived and unassigned rooms`,
      r.status === 200 && ['ZT6A', 'ZT6B', 'ZT6C', 'ZT6D', 'ZT6E'].every((x) => f.includes(x)),
      f.join(','),
    );
    check(`${label} does not see soft-deleted rooms`, !f.includes('ZT6F'));
  }
  r = await m.list(`?date=${DATE}&limit=100`);
  const rowA = r.json.rooms.find((x) => x.flightNumber === 'ZT6A');
  check(
    'row carries checklist progress (1 done of N)',
    rowA?.checklist?.done === 1 && rowA?.checklist?.total === activeTemplates,
    JSON.stringify(rowA?.checklist),
  );
  check('row carries the staff count', rowA?.memberCount === 1, rowA?.memberCount);
  check(
    'room without staff shows 0',
    r.json.rooms.find((x) => x.flightNumber === 'ZT6B')?.memberCount === 0,
  );
  check(
    'no internal fields leak (createdBy, deletedAt, archivedBy)',
    !('createdBy' in rowA) && !('deletedAt' in rowA) && !('archivedBy' in rowA),
  );
  r = await m.list(`?status=ARCHIVED&date=${DATE}`);
  check('status=ARCHIVED filter', flights(r).join() === 'ZT6E', flights(r).join());
  r = await m.list(`?status=ACTIVE&date=${DATE}&limit=100`);
  check(
    'status=ACTIVE filter excludes the archived room',
    r.status === 200 && !flights(r).includes('ZT6E') && flights(r).includes('ZT6A'),
  );
  r = await m.list(`?date=${DATE2}`);
  check(
    'date filter: only the 2nd-date room',
    flights(r).join() === 'ZT6A' && r.json.rooms[0].flightDate === DATE2,
    flights(r).join(),
  );
  r = await m.list('?search=zt6b');
  check('search is case-insensitive', flights(r).join() === 'ZT6B', flights(r).join());
  r = await m.list(`?date=${DATE}&search=${encodeURIComponent('.*(')}`);
  check(
    'regex characters in search are literal -> 200, no results',
    r.status === 200 && flights(r).length === 0,
    r.status,
  );
  r = await m.list(`?date=${DATE}&limit=2&page=1`);
  const page1 = flights(r);
  r = await m.list(`?date=${DATE}&limit=2&page=2`);
  check(
    'pagination: limit respected and pages differ',
    page1.length === 2 && flights(r).length > 0 && !flights(r).some((x) => page1.includes(x)),
  );
  check(
    'pagination: totalPages matches total',
    r.json.pagination.totalPages === Math.ceil(r.json.pagination.total / 2),
  );
  r = await m.list('?status=FOO');
  check('invalid status -> 400', r.status === 400, r.status);
  r = await m.list('?date=2099-13-45');
  check('invalid date -> 400', r.status === 400, r.status);
  r = await m.list('?limit=1000');
  check('limit above 100 -> 400', r.status === 400, r.status);
  r = await m.list(`?${encodeURIComponent('status[$ne]')}=ACTIVE`);
  check('operator-style query keys are ignored -> 200', r.status === 200, r.status);

  section('8. List: staff only see their own active rooms');
  r = await st.list(`?date=${DATE}&limit=100`);
  check(
    'EMP101 sees only ZT6A (assigned + active)',
    flights(r).join() === 'ZT6A',
    flights(r).join(),
  );
  r = await st.list('?status=ARCHIVED');
  check(
    'staff asking for ARCHIVED get nothing (archive is hidden from staff)',
    r.status === 200 && flights(r).length === 0,
    flights(r).join(),
  );
  r = await st2.list(`?date=${DATE}&limit=100`);
  check(
    'EMP102 (not assigned anywhere) sees no test rooms',
    flights(r).filter((x) => x.startsWith('ZT6')).length === 0,
    flights(r).join(),
  );
  r = await st.list('?search=zt6b');
  check(
    'staff cannot find unassigned rooms by searching',
    flights(r).length === 0,
    flights(r).join(),
  );
  await assign(roomB, u.EMP102);
  r = await st2.list(`?date=${DATE}`);
  check(
    'after assignment EMP102 sees the room straight away',
    flights(r).join() === 'ZT6B',
    flights(r).join(),
  );
  await RoomMember.updateOne(
    { roomId: roomB.id, userId: u.EMP102._id },
    { $set: { removedAt: new Date() } },
  );
  r = await st2.list(`?date=${DATE}`);
  check('after removal it disappears again', flights(r).length === 0, flights(r).join());

  // ---- 9. detail ---------------------------------------------------------------
  section('9. Room detail');
  r = await m.get(roomA.id);
  check(
    'manager GET /api/rooms/:id -> 200',
    r.status === 200 && r.json?.room?.flightNumber === 'ZT6A',
    r.status,
  );
  check(
    'detail has members (EMP101)',
    r.json?.members?.length === 1 &&
      r.json.members[0].employeeId === 'EMP101' &&
      r.json.members[0].name === u.EMP101.name,
    JSON.stringify(r.json?.members),
  );
  check(
    'detail has a checklist summary',
    r.json?.checklist?.total === activeTemplates &&
      r.json?.checklist?.done === 1 &&
      r.json?.checklist?.pending === activeTemplates - 1,
    JSON.stringify(r.json?.checklist),
  );
  check(
    'members never expose hashes or emails',
    !/hash|email/i.test(JSON.stringify(r.json.members)),
  );
  r = await st.get(roomA.id);
  check(
    'assigned staff can read the room -> 200',
    r.status === 200 && r.json?.membership,
    r.status,
  );
  r = await st.get(roomB.id);
  check('staff cannot read an unassigned room -> 404', r.status === 404, r.status);
  r = await st.get(String(archived._id));
  check('staff cannot read an archived room -> 404', r.status === 404, r.status);
  r = await m.get(roomB.id);
  check(
    'room with nobody assigned: members is empty',
    r.status === 200 && r.json.members.length === 0,
  );

  // ---- 10. edit ----------------------------------------------------------------
  section('10. Edit room');
  r = await m.patch(roomA.id, {
    origin: 'maa',
    destination: 'sin',
    scheduledDeparture: '2099-02-01T15:30:00.000Z',
  });
  check(
    'manager edits route and departure -> 200',
    r.status === 200 &&
      r.json?.room?.origin === 'MAA' &&
      r.json?.room?.destination === 'SIN' &&
      r.json?.room?.scheduledDeparture === '2099-02-01T15:30:00.000Z',
    `${r.status} ${r.json?.error?.message}`,
  );
  r = await sp.patch(roomA.id, { destination: 'DXB' });
  check(
    'supervisor can edit -> 200',
    r.status === 200 && r.json?.room?.destination === 'DXB',
    r.status,
  );
  r = await st.patch(roomA.id, { origin: 'CJB' });
  check('assigned staff cannot edit -> 403', r.status === 403, r.status);
  check('...and the room is unchanged', (await FlightRoom.findById(roomA.id)).origin === 'MAA');
  r = await m.patch(roomA.id, {});
  check('empty patch -> 400', r.status === 400, r.status);
  for (const extra of [
    { status: 'ARCHIVED' },
    { createdBy: String(u.EMP101._id) },
    { deletedAt: DEPARTURE },
    { archivedAt: DEPARTURE },
  ]) {
    r = await m.patch(roomA.id, extra);
    check(`unknown field ${Object.keys(extra)[0]} -> 400`, r.status === 400, r.status);
  }
  r = await m.patch(roomA.id, { origin: 'DXB' });
  check('origin equal to the current destination -> 400', r.status === 400, r.status);
  r = await m.patch(roomA.id, { flightNumber: 'bad number!' });
  check('invalid flight number -> 400', r.status === 400, r.status);
  r = await m.patch(roomA.id, { flightNumber: 'ZT6B' });
  check(
    'renaming onto an existing flight + date -> 409',
    r.status === 409 && /already exists/i.test(r.json?.error?.message ?? ''),
    `${r.status} ${r.json?.error?.message}`,
  );
  r = await m.patch(roomA.id, { flightNumber: 'zt6g' });
  check(
    'rename to a free number -> 200 (normalised)',
    r.status === 200 && r.json?.room?.flightNumber === 'ZT6G',
    r.status,
  );
  r = await m.patch(roomA.id, { flightNumber: 'ZT6A' });
  check('...and back -> 200', r.status === 200 && r.json?.room?.flightNumber === 'ZT6A', r.status);
  const before = await AuditLog.countDocuments({ entityId: roomA.id, action: 'ROOM_UPDATED' });
  r = await m.patch(roomA.id, { origin: 'MAA' });
  check('patch with no real change -> 200', r.status === 200, r.status);
  check(
    '...and is not audited',
    (await AuditLog.countDocuments({ entityId: roomA.id, action: 'ROOM_UPDATED' })) === before,
  );
  r = await m.patch(String(archived._id), { origin: 'MAA' });
  check('archived room cannot be edited -> 409', r.status === 409, r.status);
  r = await m.patch(String(deleted._id), { origin: 'MAA' });
  check('deleted room -> 404', r.status === 404, r.status);
  r = await m.patch(ghostId, { origin: 'MAA' });
  check('unknown room -> 404', r.status === 404, r.status);
  r = await m.patch('not-an-id', { origin: 'MAA' });
  check('malformed id -> 404 (not 500)', r.status === 404, r.status);
  check(
    'checklist is untouched by edits',
    (await RoomChecklistItem.countDocuments({ roomId: roomA.id })) === activeTemplates,
  );

  // ---- 11. audit ---------------------------------------------------------------
  section('11. Audit log');
  const ids = (await FlightRoom.find({ flightNumber: /^ZT6/ })).map((x) => x._id);
  const count = (action) => AuditLog.countDocuments({ action, entityId: { $in: ids } });
  check(
    'ROOM_CREATED recorded for each created room',
    (await count('ROOM_CREATED')) >= 5,
    await count('ROOM_CREATED'),
  );
  check('ROOM_UPDATED recorded', (await count('ROOM_UPDATED')) >= 4, await count('ROOM_UPDATED'));
  const entry = await AuditLog.findOne({ action: 'ROOM_CREATED', entityId: roomA.id });
  check(
    'creation entry names the actor and checklist size',
    String(entry?.actorId) === String(u.EMP001._id) &&
      entry?.metadata?.checklistItems === activeTemplates,
  );
  const upd = await AuditLog.findOne({ action: 'ROOM_UPDATED', entityId: roomA.id }).sort({
    createdAt: 1,
  });
  check('update entry records what changed', Boolean(upd?.metadata?.changes?.origin));
}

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
