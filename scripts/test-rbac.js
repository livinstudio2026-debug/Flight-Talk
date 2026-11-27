/**
 * Phase 4 check: role gates + room access, over REST and directly.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:rbac
 *
 * Creates temporary rooms (flight numbers ZT4A..ZT4D on 2099-01-01) and removes them afterwards.
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import { requireRole, requireRoomAccess } from '../src/lib/access.js';
import { ApiError } from '../src/lib/errors.js';
import { FlightRoom, RateLimit, RoomMember, User, ROLES, ROOM_STATUS } from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const FLIGHT_DATE = '2099-01-01';
const TEST_FLIGHTS = ['ZT4A', 'ZT4B', 'ZT4C', 'ZT4D'];

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: { $in: TEST_FLIGHTS }, flightDate: FLIGHT_DATE });
  const ids = rooms.map((r) => r._id);
  await RoomMember.deleteMany({ roomId: { $in: ids } });
  await FlightRoom.deleteMany({ _id: { $in: ids } });
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

const expectError = async (fn, status) => {
  try {
    await fn();
    return false;
  } catch (error) {
    return error instanceof ApiError && error.status === status;
  }
};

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

  // ---- fixtures ---------------------------------------------------------------
  const base = {
    flightDate: FLIGHT_DATE,
    scheduledDeparture: new Date('2099-01-01T12:00:00Z'),
    createdBy: u.EMP001._id,
  };
  const roomA = await FlightRoom.create({ ...base, flightNumber: 'ZT4A' }); // active, EMP101 assigned
  const roomB = await FlightRoom.create({ ...base, flightNumber: 'ZT4B' }); // active, nobody assigned
  const roomC = await FlightRoom.create({
    ...base,
    flightNumber: 'ZT4C',
    status: ROOM_STATUS.ARCHIVED,
    archivedAt: new Date(),
    archivedBy: u.EMP001._id,
  }); // archived, EMP101 assigned
  const roomD = await FlightRoom.create({ ...base, flightNumber: 'ZT4D', deletedAt: new Date() }); // soft-deleted

  const assign = (room, user, extra = {}) =>
    RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id, ...extra });
  await assign(roomA, u.EMP101);
  await assign(roomC, u.EMP101);
  await assign(roomD, u.EMP101);
  await assign(roomA, u.EMP103, { removedAt: new Date() }); // removed from room A

  const get = (jar, room) => call(`/api/rooms/${room._id ?? room}`, { jar });
  const ghostId = String(new mongoose.Types.ObjectId());

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  let r = await get(undefined, roomA);
  check('GET /api/rooms/:id without cookie -> 401', r.status === 401, r.status);

  // ---- 2. manager & supervisor -------------------------------------------------
  section('2. Manager and supervisor see every live room');
  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  for (const [label, session] of [['manager', mgr], ['supervisor', sup]]) {
    r = await get(session.jar, roomA);
    check(`${label} -> active room (assigned) 200`, r.status === 200 && r.json?.room?.flightNumber === 'ZT4A', r.status);
    r = await get(session.jar, roomB);
    check(`${label} -> active room (nobody assigned) 200`, r.status === 200, r.status);
    r = await get(session.jar, roomC);
    check(`${label} -> archived room 200 (read)`, r.status === 200 && r.json?.room?.status === 'ARCHIVED', r.status);
    r = await get(session.jar, roomD);
    check(`${label} -> soft-deleted room 404`, r.status === 404, r.status);
  }

  // ---- 3. assigned staff -------------------------------------------------------
  section('3. Staff: only assigned, active rooms');
  const s101 = await loginAs('EMP101');
  r = await get(s101.jar, roomA);
  check('EMP101 -> assigned active room 200', r.status === 200 && r.json?.membership, r.status);
  r = await get(s101.jar, roomB);
  const notAssigned = r;
  check('EMP101 -> room they are NOT assigned to -> 404', r.status === 404, r.status);
  r = await get(s101.jar, roomC);
  check('EMP101 -> assigned but ARCHIVED room -> 404', r.status === 404, r.status);
  r = await get(s101.jar, roomD);
  check('EMP101 -> assigned but soft-deleted room -> 404', r.status === 404, r.status);
  r = await get(s101.jar, ghostId);
  check('EMP101 -> room id that does not exist -> 404', r.status === 404, r.status);
  check(
    'unassigned and non-existent rooms look identical (no existence leak)',
    r.json?.error?.message === notAssigned.json?.error?.message,
  );
  r = await get(s101.jar, 'not-an-id');
  check('malformed room id -> 404 (not 500)', r.status === 404, r.status);
  r = await get(s101.jar, 'abcdefghijkl'); // 12 chars: Mongoose would wrongly accept this as an ObjectId
  check('12-character string id -> 404 (not 500)', r.status === 404, r.status);

  // ---- 4. unassigned / removed staff ------------------------------------------
  section('4. Staff without a (current) assignment');
  const s102 = await loginAs('EMP102');
  r = await get(s102.jar, roomA);
  check('EMP102 (never assigned) -> room A 404', r.status === 404, r.status);
  const s103 = await loginAs('EMP103');
  r = await get(s103.jar, roomA);
  check('EMP103 (removed from room A) -> 404', r.status === 404, r.status);

  // ---- 5. changes take effect immediately -------------------------------------
  section('5. Assignment changes apply immediately');
  await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP101._id }, { $set: { removedAt: new Date() } });
  r = await get(s101.jar, roomA);
  check('EMP101 removed from room A -> next request 404', r.status === 404, r.status);
  await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP101._id }, { $set: { removedAt: null } });
  r = await get(s101.jar, roomA);
  check('EMP101 re-assigned -> 200 again', r.status === 200, r.status);
  await RoomMember.create({ roomId: roomB._id, userId: u.EMP102._id, assignedBy: u.EMP001._id });
  r = await get(s102.jar, roomB);
  check('EMP102 newly assigned to room B -> 200 (full access, no re-login)', r.status === 200, r.status);

  // ---- 6. requireRole (direct) ------------------------------------------------
  section('6. requireRole');
  check('manager passes MANAGER gate', !(await expectError(async () => requireRole(u.EMP001, ROLES.MANAGER), 403)));
  check('supervisor blocked by MANAGER gate -> 403', await expectError(async () => requireRole(u.EMP002, ROLES.MANAGER), 403));
  check('staff blocked by MANAGER+SUPERVISOR gate -> 403', await expectError(async () => requireRole(u.EMP101, ROLES.MANAGER, ROLES.SUPERVISOR), 403));
  check('supervisor passes MANAGER+SUPERVISOR gate', !(await expectError(async () => requireRole(u.EMP002, ROLES.MANAGER, ROLES.SUPERVISOR), 403)));
  check('array form works: requireRole(user, [roles])', !(await expectError(async () => requireRole(u.EMP001, [ROLES.MANAGER]), 403)));

  // ---- 7. requireRoomAccess write rules (direct) -------------------------------
  section('7. requireRoomAccess({ write })');
  const A = String(roomA._id);
  const B = String(roomB._id);
  const C = String(roomC._id);
  let access = await requireRoomAccess(u.EMP101, A, { write: true });
  check('assigned staff can write to an ACTIVE room', String(access.room._id) === A);
  check('unassigned staff cannot write -> 404', await expectError(() => requireRoomAccess(u.EMP103, A, { write: true }), 404));
  check('staff cannot write to archived room -> 404', await expectError(() => requireRoomAccess(u.EMP101, C, { write: true }), 404));
  access = await requireRoomAccess(u.EMP001, B, { write: true });
  check('manager can write to any ACTIVE room', String(access.room._id) === B);
  access = await requireRoomAccess(u.EMP002, B, { write: true });
  check('supervisor can write to any ACTIVE room', String(access.room._id) === B);
  check('manager write to ARCHIVED room -> 409 (read-only)', await expectError(() => requireRoomAccess(u.EMP001, C, { write: true }), 409));
  access = await requireRoomAccess(u.EMP001, C, { write: true, allowArchivedWrite: true });
  check('...unless the route opts in (e.g. deleting an archive)', String(access.room._id) === C);
  access = await requireRoomAccess(u.EMP001, C);
  check('manager can read an archived room', String(access.room._id) === C);
  check('deleted room -> 404 even for manager', await expectError(() => requireRoomAccess(u.EMP001, String(roomD._id)), 404));
}

main()
  .catch((error) => {
    state.failed += 1;
    console.error('\nTest run crashed:', error);
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch {
      /* ignore */
    }
    await disconnectDB().catch(() => {});
    console.log(`\n${state.failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${state.passed} passed, ${state.failed} failed`);
    process.exit(state.failed === 0 ? 0 : 1);
  });
