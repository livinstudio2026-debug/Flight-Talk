/**
 * Phase 7 check: staff allocation, over REST.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:allocation
 *
 * Creates temporary rooms (flight numbers ZT7A..ZT7D on 2099-03-01) and one temporary
 * deactivated user (ZT7OFF), and removes them all afterwards.
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import {
  AuditLog,
  FlightRoom,
  Notification,
  RateLimit,
  RoomMember,
  ROOM_STATUS,
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-03-01';
const DEPARTURE = new Date('2099-03-01T12:00:00.000Z');
const ghostId = String(new mongoose.Types.ObjectId());

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT7/ });
  const ids = rooms.map((r) => r._id);
  await RoomMember.deleteMany({ roomId: { $in: ids } });
  await AuditLog.deleteMany({ entity: 'FlightRoom', entityId: { $in: ids } });
  await Notification.deleteMany({ 'payload.roomId': { $in: ids.map(String) } });
  await FlightRoom.deleteMany({ _id: { $in: ids } });
  await User.deleteMany({ employeeId: 'ZT7OFF' });
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

const api = (jar) => ({
  assign: (roomId, body) => call(`/api/rooms/${roomId}/members`, { method: 'POST', jar, body }),
  members: (roomId) => call(`/api/rooms/${roomId}/members`, { jar }),
  remove: (roomId, userId) =>
    call(`/api/rooms/${roomId}/members/${userId}`, { method: 'DELETE', jar }),
  assignable: (roomId, qs = '') => call(`/api/rooms/${roomId}/assignable${qs}`, { jar }),
  room: (roomId) => call(`/api/rooms/${roomId}`, { jar }),
  list: (qs = '') => call(`/api/rooms${qs}`, { jar }),
});
const ids = (r) => (r.json?.members ?? []).map((m) => m.employeeId).sort();
const flights = (r) => (r.json?.rooms ?? []).map((x) => x.flightNumber);
const mkRoom = (flightNumber, extra = {}) =>
  FlightRoom.create({
    flightNumber,
    flightDate: DATE,
    origin: 'CJB',
    destination: 'DXB',
    scheduledDeparture: DEPARTURE,
    createdBy: managerId,
    ...extra,
  });
let managerId;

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
  managerId = u.EMP001._id;
  await cleanup();
  await User.updateMany(
    { employeeId: { $in: Object.keys(u) } },
    { $set: { mustChangePassword: false, isActive: true } },
  );
  const off = await User.create({
    name: 'Zed Inactive',
    employeeId: 'ZT7OFF',
    email: 'zt7off@flighttalk.test',
    passwordHash: 'not-a-real-hash',
    role: 'STAFF',
    isActive: false,
  });

  const roomA = await mkRoom('ZT7A');
  const roomB = await mkRoom('ZT7B');
  const archived = await mkRoom('ZT7C', {
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: managerId,
  });
  const deleted = await mkRoom('ZT7D', { deletedAt: new Date() });
  const A = String(roomA._id);
  const B = String(roomB._id);
  const uid = (e) => String(u[e]._id);

  const anon = api(undefined);
  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const m = api(mgr.jar);
  const sp = api(sup.jar);
  const st = api(s101.jar);
  const st2 = api(s102.jar);

  const rows = (roomId) => RoomMember.countDocuments({ roomId });
  const notes = (user, roomId) =>
    Notification.countDocuments({ userId: user._id, type: 'ROOM_ASSIGNED', 'payload.roomId': roomId });
  const audits = (action, roomId) => AuditLog.countDocuments({ action, entityId: roomId });

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  check('POST members -> 401', (await anon.assign(A, { userIds: [uid('EMP101')] })).status === 401);
  check('GET members -> 401', (await anon.members(A)).status === 401);
  check('DELETE member -> 401', (await anon.remove(A, uid('EMP101'))).status === 401);
  check('GET assignable -> 401', (await anon.assignable(A)).status === 401);

  // ---- 2. only managers --------------------------------------------------------
  section('2. Only managers may allocate');
  let r = await sp.assign(A, { userIds: [uid('EMP101')] });
  check('supervisor POST -> 403', r.status === 403, r.status);
  check('supervisor GET members -> 403', (await sp.members(A)).status === 403);
  check('supervisor DELETE -> 403', (await sp.remove(A, uid('EMP101'))).status === 403);
  check('supervisor GET assignable -> 403', (await sp.assignable(A)).status === 403);
  r = await st.assign(A, { userIds: [uid('EMP101')] });
  check('staff POST (self-assign) -> 403', r.status === 403, r.status);
  check('staff GET members -> 403', (await st.members(A)).status === 403);
  check('staff DELETE -> 403', (await st.remove(A, uid('EMP101'))).status === 403);
  check('staff GET assignable -> 403', (await st.assignable(A)).status === 403);
  check('...and nobody was assigned', (await rows(A)) === 0);

  // ---- 3. validation -----------------------------------------------------------
  section('3. Validation');
  const bad = async (name, body) => {
    const res = await m.assign(A, body);
    check(`${name} -> 400`, res.status === 400, `${res.status} ${res.json?.error?.message}`);
  };
  r = await m.assign(A, {});
  check(
    'empty body -> 400 with field details',
    r.status === 400 && Array.isArray(r.json?.error?.details),
    r.status,
  );
  await bad('empty list', { userIds: [] });
  await bad('userIds not a list', { userIds: uid('EMP101') });
  await bad('malformed id', { userIds: ['not-an-id'] });
  await bad('operator object instead of an id', { userIds: [{ $ne: null }] });
  await bad('unknown field', { userIds: [uid('EMP101')], role: 'MANAGER' });
  await bad('more than 50 ids', {
    userIds: Array.from({ length: 51 }, () => String(new mongoose.Types.ObjectId())),
  });
  r = await call(`/api/rooms/${A}/members`, { method: 'POST', jar: mgr.jar });
  check('missing body -> 400', r.status === 400, r.status);
  check('nothing was assigned by the rejected requests', (await rows(A)) === 0);

  // ---- 4. who can be assigned --------------------------------------------------
  section('4. Only active staff / supervisors');
  r = await m.assign(A, { userIds: [uid('EMP001')] });
  check('a manager cannot be assigned -> 400', r.status === 400, r.status);
  r = await m.assign(A, { userIds: [String(off._id)] });
  check(
    'a deactivated user cannot be assigned -> 400',
    r.status === 400 && /deactivated/i.test(r.json?.error?.details?.[0]?.message ?? ''),
    `${r.status} ${r.json?.error?.details?.[0]?.message}`,
  );
  r = await m.assign(A, { userIds: [ghostId] });
  check('an unknown user id -> 400', r.status === 400, r.status);
  r = await m.assign(A, { userIds: [uid('EMP101'), uid('EMP001')] });
  check('one bad id rejects the whole batch -> 400', r.status === 400, r.status);
  check('...and the valid user was NOT assigned either', (await rows(A)) === 0);

  // ---- 5. room rules -----------------------------------------------------------
  section('5. Room rules');
  r = await m.assign(String(archived._id), { userIds: [uid('EMP101')] });
  check('archived room: assign -> 409', r.status === 409, r.status);
  r = await m.assign(String(deleted._id), { userIds: [uid('EMP101')] });
  check('deleted room: assign -> 404', r.status === 404, r.status);
  r = await m.assign(ghostId, { userIds: [uid('EMP101')] });
  check('unknown room -> 404', r.status === 404, r.status);
  r = await m.assign('not-an-id', { userIds: [uid('EMP101')] });
  check('malformed room id -> 404 (not 500)', r.status === 404, r.status);
  r = await m.members(String(archived._id));
  check('manager can still list members of an archived room', r.status === 200, r.status);
  check(
    'archived room: nothing was assigned',
    (await rows(String(archived._id))) === 0 && (await rows(String(deleted._id))) === 0,
  );

  // ---- 6. assign ---------------------------------------------------------------
  section('6. Assign');
  check('EMP101 starts without access', (await st.room(A)).status === 404);
  r = await m.assign(A, { userIds: [uid('EMP101')] });
  check('assign one person -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  check(
    'response lists who was assigned',
    r.json?.assigned?.length === 1 &&
      r.json.assigned[0].employeeId === 'EMP101' &&
      r.json.alreadyAssigned?.length === 0,
    JSON.stringify(r.json),
  );
  const row = await RoomMember.findOne({ roomId: A, userId: u.EMP101._id });
  check(
    'a roomMembers row exists, assigned by the manager, not removed',
    row && String(row.assignedBy) === String(managerId) && row.removedAt === null,
  );
  check('a ROOM_ASSIGNED notification was created for EMP101', (await notes(u.EMP101, A)) === 1);
  const note = await Notification.findOne({ userId: u.EMP101._id, 'payload.roomId': A });
  check(
    'notification carries the flight details',
    note?.payload?.flightNumber === 'ZT7A' && note?.payload?.flightDate === DATE && !note?.readAt,
    JSON.stringify(note?.payload),
  );
  const audit = await AuditLog.findOne({ action: 'MEMBER_ASSIGNED', entityId: A });
  check(
    'MEMBER_ASSIGNED audit names the actor and the member',
    String(audit?.actorId) === String(managerId) &&
      audit?.metadata?.employeeId === 'EMP101' &&
      audit?.metadata?.reassigned === false,
    JSON.stringify(audit?.metadata),
  );
  r = await st.room(A);
  check('EMP101 can open the room immediately -> 200', r.status === 200 && r.json?.membership, r.status);
  check('...and it is in EMP101 room list', flights(await st.list(`?date=${DATE}`)).join() === 'ZT7A');

  r = await m.assign(A, { userIds: [uid('EMP102'), uid('EMP103'), uid('EMP102')] });
  check('assign many (with a repeated id) -> 201', r.status === 201, r.status);
  check(
    'repeated id is counted once',
    r.json?.assigned?.length === 2 && (await rows(A)) === 3,
    `${r.json?.assigned?.length} / ${await rows(A)}`,
  );
  r = await m.assign(A, { userIds: [uid('EMP002')] });
  check('a supervisor can be assigned -> 201', r.status === 201, r.status);

  section('7. Assigning someone twice');
  r = await m.assign(A, { userIds: [uid('EMP101')] });
  check(
    'already assigned -> 200, reported as alreadyAssigned',
    r.status === 200 && r.json?.assigned?.length === 0 && r.json?.alreadyAssigned?.[0]?.employeeId === 'EMP101',
    `${r.status} ${JSON.stringify(r.json)}`,
  );
  r = await m.assign(A, { userIds: [uid('EMP101'), uid('EMP102')] });
  check('...also when mixed with other already-assigned people', r.status === 200, r.status);
  check('still one row per person (4 total)', (await rows(A)) === 4, await rows(A));
  check('no duplicate notification', (await notes(u.EMP101, A)) === 1);
  check('no duplicate audit entry', (await audits('MEMBER_ASSIGNED', A)) === 4, await audits('MEMBER_ASSIGNED', A));

  // ---- 8. list members ---------------------------------------------------------
  section('8. List members');
  r = await m.members(A);
  check(
    'manager sees the 4 current members',
    r.status === 200 && ids(r).join() === 'EMP002,EMP101,EMP102,EMP103',
    ids(r).join(),
  );
  const arun = r.json.members.find((x) => x.employeeId === 'EMP101');
  check(
    'member row has name, role, assignedAt and who assigned',
    arun?.name === u.EMP101.name && arun?.role === 'STAFF' && arun?.assignedAt && arun?.assignedBy === u.EMP001.name,
    JSON.stringify(arun),
  );
  check('members never expose emails or hashes', !/email|hash/i.test(JSON.stringify(r.json)));
  r = await m.members(B);
  check('room with nobody assigned -> empty list', r.status === 200 && r.json.members.length === 0);
  r = await m.list(`?date=${DATE}&limit=100`);
  check(
    'room list memberCount matches',
    r.json?.rooms?.find((x) => x.flightNumber === 'ZT7A')?.memberCount === 4 &&
      r.json?.rooms?.find((x) => x.flightNumber === 'ZT7B')?.memberCount === 0,
  );
  check('room detail lists the same 4 members', (await m.room(A)).json?.members?.length === 4);

  // ---- 9. assignable candidates ------------------------------------------------
  section('9. Assignable candidates');
  r = await m.assignable(B);
  const cand = (r.json?.users ?? []).map((x) => x.employeeId);
  check(
    'empty room: all active staff and the supervisor are candidates',
    r.status === 200 && ['EMP002', 'EMP101', 'EMP102', 'EMP103'].every((x) => cand.includes(x)),
    cand.join(),
  );
  check('managers are not candidates', !cand.includes('EMP001'));
  check('deactivated users are not candidates', !cand.includes('ZT7OFF'));
  check('candidate rows carry no email or hash', !/email|hash/i.test(JSON.stringify(r.json)));
  r = await m.assignable(A);
  check(
    'people already in the room are not candidates',
    !(r.json?.users ?? []).some((x) => ['EMP002', 'EMP101', 'EMP102', 'EMP103'].includes(x.employeeId)),
  );
  r = await m.assignable(B, `?search=${u.EMP101.name.toLowerCase()}`);
  check(
    'search by name is case-insensitive',
    (r.json?.users ?? []).some((x) => x.employeeId === 'EMP101'),
    JSON.stringify(r.json?.users?.map((x) => x.employeeId)),
  );
  r = await m.assignable(B, '?search=EMP103');
  check('search by employee ID', r.json?.users?.length === 1 && r.json.users[0].employeeId === 'EMP103');
  r = await m.assignable(B, `?search=${encodeURIComponent('.*(')}`);
  check('regex characters are literal -> 200, no results', r.status === 200 && r.json.users.length === 0, r.status);
  r = await m.assignable(B, '?limit=1');
  check('limit is respected', r.json?.users?.length === 1);
  r = await m.assignable(B, '?limit=1000');
  check('limit above 100 -> 400', r.status === 400, r.status);
  r = await m.assignable(ghostId);
  check('unknown room -> 404', r.status === 404, r.status);

  // ---- 10. remove --------------------------------------------------------------
  section('10. Remove');
  r = await st2.room(A);
  check('EMP102 has access before removal', r.status === 200, r.status);
  r = await m.remove(A, uid('EMP102'));
  check(
    'remove EMP102 -> 200',
    r.status === 200 && r.json?.removed?.employeeId === 'EMP102',
    `${r.status} ${r.json?.error?.message}`,
  );
  const gone = await RoomMember.findOne({ roomId: A, userId: u.EMP102._id });
  check('the row is kept with removedAt set (history preserved)', gone && gone.removedAt instanceof Date);
  r = await st2.room(A);
  check('EMP102 gets 404 on the very next request', r.status === 404, r.status);
  check('...and the room left EMP102 list', flights(await st2.list(`?date=${DATE}`)).length === 0);
  r = await m.members(A);
  check('member list no longer shows EMP102', ids(r).join() === 'EMP002,EMP101,EMP103', ids(r).join());
  check(
    'MEMBER_REMOVED audit recorded',
    (await audits('MEMBER_REMOVED', A)) === 1 &&
      (await AuditLog.findOne({ action: 'MEMBER_REMOVED', entityId: A }))?.metadata?.employeeId === 'EMP102',
  );
  r = await m.assignable(A, '?search=EMP102');
  check('a removed person is a candidate again', r.json?.users?.[0]?.employeeId === 'EMP102');
  r = await m.remove(A, uid('EMP102'));
  check('removing again -> 404', r.status === 404, r.status);
  r = await m.remove(A, uid('EMP001'));
  check('removing someone never assigned -> 404', r.status === 404, r.status);
  r = await m.remove(A, 'not-an-id');
  check('malformed user id -> 404 (not 500)', r.status === 404, r.status);
  r = await m.remove(String(archived._id), uid('EMP101'));
  check('archived room: remove -> 409', r.status === 409, r.status);
  r = await m.remove(ghostId, uid('EMP101'));
  check('unknown room -> 404', r.status === 404, r.status);
  check('other members are untouched', (await m.members(A)).json.members.length === 3);

  // ---- 11. re-assign -----------------------------------------------------------
  section('11. Re-assigning a removed person');
  const oldRow = await RoomMember.findOne({ roomId: A, userId: u.EMP102._id });
  await new Promise((resolve) => setTimeout(resolve, 20));
  r = await m.assign(A, { userIds: [uid('EMP102')] });
  check('re-assign -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  const newRow = await RoomMember.findOne({ roomId: A, userId: u.EMP102._id });
  check(
    'the SAME row is revived (unique index respected)',
    String(newRow._id) === String(oldRow._id) &&
      (await RoomMember.countDocuments({ roomId: A, userId: u.EMP102._id })) === 1 &&
      newRow.removedAt === null &&
      newRow.assignedAt > oldRow.assignedAt,
  );
  check('EMP102 can open the room again -> 200', (await st2.room(A)).status === 200);
  check('a second notification was created', (await notes(u.EMP102, A)) === 2, await notes(u.EMP102, A));
  check(
    'audit marks it as reassigned',
    Boolean(
      await AuditLog.findOne({
        action: 'MEMBER_ASSIGNED',
        entityId: A,
        'metadata.employeeId': 'EMP102',
        'metadata.reassigned': true,
      }),
    ),
  );

  // ---- 12. rooms are independent -----------------------------------------------
  section('12. Rooms are independent');
  r = await m.assign(B, { userIds: [uid('EMP103')] });
  check('EMP103 assigned to room B -> 201', r.status === 201, r.status);
  await m.remove(A, uid('EMP103'));
  check(
    'removing EMP103 from A keeps them in B',
    (await st.list(`?date=${DATE}`)).status === 200 &&
      ids(await m.members(B)).join() === 'EMP103' &&
      ids(await m.members(A)).join() === 'EMP002,EMP101,EMP102',
  );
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
