/**
 * Phase 5 check: staff / user management (manager only), over REST.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:users
 *
 * Creates temporary accounts (employee IDs ZU5A, ZU5B, ZU5M) and removes them afterwards.
 * Briefly deactivates EMP001 (and any other active manager) to test the "last manager"
 * rules; everything is restored at the end.
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import { AuditLog, RateLimit, RefreshToken, ROLES, User } from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TEMP_RX = /^ZU5/;
const ghostId = String(new mongoose.Types.ObjectId());
const parkedManagers = []; // other active managers switched off for the "last manager" test

const clearLoginLimits = () => RateLimit.deleteMany({ key: { $regex: /^(login:|pwchange:)/ } });

async function cleanup() {
  const temps = await User.find({ employeeId: TEMP_RX });
  const ids = temps.map((u) => u._id);
  await RefreshToken.deleteMany({ userId: { $in: ids } });
  await AuditLog.deleteMany({ entity: 'User', entityId: { $in: ids } });
  await User.deleteMany({ _id: { $in: ids } });
  if (parkedManagers.length)
    await User.updateMany({ _id: { $in: parkedManagers } }, { $set: { isActive: true } });
  await User.updateOne(
    { employeeId: 'EMP001' },
    { $set: { isActive: true, failedLoginAttempts: 0, lockUntil: null } },
  );
  await clearLoginLimits();
}

const api = (jar) => ({
  list: (qs = '') => call(`/api/users${qs}`, { jar }),
  create: (body) => call('/api/users', { method: 'POST', jar, body }),
  get: (id) => call(`/api/users/${id}`, { jar }),
  patch: (id, body) => call(`/api/users/${id}`, { method: 'PATCH', jar, body }),
  status: (id, body) => call(`/api/users/${id}/status`, { method: 'PATCH', jar, body }),
  reset: (id, body) => call(`/api/users/${id}/reset-password`, { method: 'POST', jar, body }),
});

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

  const emp = {};
  for (const id of ['EMP001', 'EMP002', 'EMP101']) {
    emp[id] = await User.findOne({ employeeId: id });
    if (!emp[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  await cleanup();
  await User.updateMany(
    { employeeId: { $in: ['EMP001', 'EMP002', 'EMP101'] } },
    { $set: { mustChangePassword: false } },
  );
  const target = String(emp.EMP101._id);

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  const anon = api(undefined);
  const noAuth = {
    'GET /api/users': await anon.list(),
    'POST /api/users': await anon.create({}),
    'GET /api/users/:id': await anon.get(target),
    'PATCH /api/users/:id': await anon.patch(target, { name: 'x' }),
    'PATCH /api/users/:id/status': await anon.status(target, { isActive: false }),
    'POST /api/users/:id/reset-password': await anon.reset(target, {}),
  };
  for (const [name, r] of Object.entries(noAuth))
    check(`${name} without cookie -> 401`, r.status === 401, r.status);

  // ---- 2. supervisors and staff are locked out ---------------------------------
  section('2. Only managers: supervisor and staff get 403 everywhere');
  const sup = await loginAs('EMP002');
  const stf = await loginAs('EMP101');
  for (const [label, session] of [
    ['supervisor', sup],
    ['staff', stf],
  ]) {
    const a = api(session.jar);
    const results = {
      'GET /api/users': await a.list(),
      'POST /api/users': await a.create({
        name: 'X',
        employeeId: 'ZU5X',
        email: 'zu5x@flighttalk.test',
        role: 'STAFF',
      }),
      'GET /api/users/:id': await a.get(target),
      'PATCH /api/users/:id': await a.patch(target, { name: 'Hacked' }),
      'PATCH /api/users/:id/status': await a.status(target, { isActive: false }),
      'POST /api/users/:id/reset-password': await a.reset(target, {}),
    };
    for (const [name, r] of Object.entries(results))
      check(`${label}: ${name} -> 403`, r.status === 403, r.status);
  }
  check(
    '...and nothing was created or changed',
    !(await User.exists({ employeeId: 'ZU5X' })) &&
      (await User.findById(target)).name === emp.EMP101.name,
  );

  // ---- 3. create ---------------------------------------------------------------
  section('3. Create account');
  const mgr = await loginAs('EMP001');
  const m = api(mgr.jar);
  let r = await m.create({});
  check(
    'empty body -> 400 with field details',
    r.status === 400 && Array.isArray(r.json?.error?.details),
    r.status,
  );
  r = await m.create({
    name: 'Zed',
    employeeId: 'ZU5A',
    email: 'zu5a@flighttalk.test',
    role: 'ADMIN',
  });
  check('invalid role -> 400', r.status === 400, r.status);
  r = await m.create({ name: 'Zed', employeeId: 'ZU5A', email: 'not-an-email', role: 'STAFF' });
  check('invalid email -> 400', r.status === 400, r.status);
  r = await m.create({
    name: 'Zed',
    employeeId: 'ZU5A',
    email: 'zu5a@flighttalk.test',
    role: 'STAFF',
    temporaryPassword: 'weak',
  });
  check('weak temporary password -> 400', r.status === 400, r.status);
  r = await m.create({
    name: 'Zed',
    employeeId: 'ZU5A',
    email: 'zu5a@flighttalk.test',
    role: 'STAFF',
    isActive: false,
  });
  check('unknown field (isActive) rejected -> 400', r.status === 400, r.status);
  r = await m.create({
    name: 'Zed',
    employeeId: 'ZU5A',
    email: 'zu5a@flighttalk.test',
    role: 'STAFF',
    passwordHash: 'x',
  });
  check('unknown field (passwordHash) rejected -> 400', r.status === 400, r.status);
  check(
    'nothing was created by the rejected requests',
    !(await User.exists({ employeeId: TEMP_RX })),
  );

  r = await m.create({
    name: ' Zed Alpha ',
    employeeId: 'zu5a',
    email: ' ZU5A@FlightTalk.test ',
    role: 'STAFF',
    department: 'Ramp',
  });
  const zu5a = r.json?.user;
  const zu5aPassword = r.json?.temporaryPassword;
  check('create (generated password) -> 201', r.status === 201, r.status);
  check(
    'employee ID upper-cased, email lower-cased, name trimmed',
    zu5a?.employeeId === 'ZU5A' &&
      zu5a?.email === 'zu5a@flighttalk.test' &&
      zu5a?.name === 'Zed Alpha',
  );
  check(
    'server returns the generated temporary password once',
    typeof zu5aPassword === 'string' && zu5aPassword.length >= 8,
  );
  check(
    'new account is active and flagged mustChangePassword',
    zu5a?.isActive === true && zu5a?.mustChangePassword === true,
  );
  check('password hash is never returned', !JSON.stringify(r.json).toLowerCase().includes('hash'));
  const stored = await User.findOne({ employeeId: 'ZU5A' }).select('+passwordHash');
  check(
    'stored password is a bcrypt hash, not plain text',
    stored.passwordHash.startsWith('$2') && stored.passwordHash !== zu5aPassword,
  );

  r = await m.create({
    name: 'Dup',
    employeeId: 'ZU5A',
    email: 'other@flighttalk.test',
    role: 'STAFF',
  });
  check(
    'duplicate employee ID -> 409 with clear message',
    r.status === 409 && /employee id/i.test(r.json?.error?.message ?? ''),
    `${r.status} ${r.json?.error?.message}`,
  );
  r = await m.create({
    name: 'Dup',
    employeeId: 'ZU5Q',
    email: 'ZU5A@flighttalk.test',
    role: 'STAFF',
  });
  check(
    'duplicate email (any case) -> 409 with clear message',
    r.status === 409 && /email/i.test(r.json?.error?.message ?? ''),
    `${r.status} ${r.json?.error?.message}`,
  );

  r = await m.create({
    name: 'Zed Bravo',
    employeeId: 'ZU5B',
    email: 'zu5b@flighttalk.test',
    role: 'STAFF',
    temporaryPassword: 'Temp1234',
  });
  const zu5b = r.json?.user;
  check(
    'create with a supplied password -> 201 and the password is NOT echoed back',
    r.status === 201 && r.json?.temporaryPassword === undefined,
    r.status,
  );

  // ---- 4. the new user can sign in, but must change the temporary password -----
  section('4. New account: first sign-in');
  let s = await loginAs('ZU5A', zu5aPassword);
  check('new staff signs in with the generated password -> 200', s.status === 200, s.status);
  check('login reports mustChangePassword', s.json?.user?.mustChangePassword === true);
  r = await call('/api/auth/me', { jar: s.jar });
  check(
    '/api/auth/me still works (needed by the change-password page)',
    r.status === 200,
    r.status,
  );
  r = await call(`/api/rooms/${ghostId}`, { jar: s.jar });
  check(
    'other APIs are blocked until the password is changed -> 403',
    r.status === 403 && /change/i.test(r.json?.error?.message ?? ''),
    `${r.status} ${r.json?.error?.message}`,
  );
  r = await call('/api/auth/change-password', {
    method: 'POST',
    jar: s.jar,
    body: { currentPassword: zu5aPassword, newPassword: 'Brand-New9pass' },
  });
  check('change-password works while flagged -> 200', r.status === 200, r.status);
  r = await call(`/api/rooms/${ghostId}`, { jar: s.jar });
  check(
    'after changing it, APIs work again (404 for unknown room, not 403)',
    r.status === 404,
    r.status,
  );
  check(
    'flag cleared in the database',
    (await User.findOne({ employeeId: 'ZU5A' })).mustChangePassword === false,
  );
  s = await loginAs('ZU5A', 'Brand-New9pass');
  check(
    'signs in with the new password -> 200',
    s.status === 200 && s.json?.user?.mustChangePassword === false,
    s.status,
  );

  // ---- 5. list, filter, search, paginate ---------------------------------------
  section('5. List, search, filter, pagination');
  r = await m.list();
  check(
    'GET /api/users -> 200 with users + pagination',
    r.status === 200 && Array.isArray(r.json?.users) && r.json?.pagination?.total >= 7,
    r.status,
  );
  check(
    'list never exposes password hashes',
    !JSON.stringify(r.json).toLowerCase().includes('passwordhash') && !r.text.includes('$2'),
  );
  check(
    'list contains the new accounts',
    ['ZU5A', 'ZU5B'].every((id) => r.json.users.some((u) => u.employeeId === id)) ||
      r.json.pagination.totalPages > 1,
  );
  r = await m.list('?role=STAFF&limit=100');
  check(
    'role filter returns only that role',
    r.status === 200 && r.json.users.length > 0 && r.json.users.every((u) => u.role === 'STAFF'),
    r.status,
  );
  r = await m.list('?search=zu5a');
  check(
    'search by employee ID (case-insensitive) finds exactly ZU5A',
    r.json?.users?.length === 1 && r.json.users[0].employeeId === 'ZU5A',
    JSON.stringify(r.json?.users?.map((u) => u.employeeId)),
  );
  r = await m.list('?search=zed%20bravo');
  check('search by name', r.json?.users?.length === 1 && r.json.users[0].employeeId === 'ZU5B');
  r = await m.list('?search=zu5b@flight');
  check(
    'search by email fragment',
    r.json?.users?.length === 1 && r.json.users[0].employeeId === 'ZU5B',
  );
  r = await m.list(`?search=${encodeURIComponent('.*(')}`);
  check(
    'regex characters in search are treated literally -> 200, no results (not 500)',
    r.status === 200 && r.json?.users?.length === 0,
    r.status,
  );
  r = await m.list('?active=false&search=ZU5');
  check(
    'active=false filter excludes active accounts',
    r.status === 200 && r.json.users.length === 0,
    r.status,
  );
  r = await m.list('?limit=2&page=1');
  const p1 = r;
  r = await m.list('?limit=2&page=2');
  check(
    'pagination: limit respected, pages differ',
    p1.json?.users?.length === 2 &&
      r.json?.users?.length > 0 &&
      p1.json.users[0].id !== r.json.users[0].id,
  );
  check(
    'pagination: totalPages is consistent with total',
    p1.json.pagination.totalPages === Math.ceil(p1.json.pagination.total / 2),
  );
  r = await m.list('?page=9999');
  check(
    'page past the end -> 200 with an empty list',
    r.status === 200 && r.json?.users?.length === 0,
    r.status,
  );
  r = await m.list('?role=ADMIN');
  check('invalid role filter -> 400', r.status === 400, r.status);
  r = await m.list('?limit=1000');
  check('limit above 100 -> 400', r.status === 400, r.status);
  r = await m.list(`?${encodeURIComponent('role[$ne]')}=STAFF`);
  check('operator-style query keys are ignored, not executed -> 200', r.status === 200, r.status);

  // ---- 6. get one --------------------------------------------------------------
  section('6. Get one account');
  r = await m.get(zu5a.id);
  check(
    'GET /api/users/:id -> 200',
    r.status === 200 && r.json?.user?.employeeId === 'ZU5A',
    r.status,
  );
  r = await m.get(ghostId);
  check('unknown id -> 404', r.status === 404, r.status);
  r = await m.get('not-an-id');
  check('malformed id -> 404 (not 500)', r.status === 404, r.status);
  r = await m.get('abcdefghijkl');
  check('12-character id -> 404 (not 500)', r.status === 404, r.status);

  // ---- 7. edit -----------------------------------------------------------------
  section('7. Edit account');
  r = await m.patch(zu5a.id, { name: 'Zed Alpha Two', department: 'Cargo' });
  check(
    'PATCH name + department -> 200',
    r.status === 200 &&
      r.json?.user?.name === 'Zed Alpha Two' &&
      r.json?.user?.department === 'Cargo',
    r.status,
  );
  r = await m.patch(zu5a.id, {});
  check('empty patch -> 400', r.status === 400, r.status);
  r = await m.patch(zu5a.id, { employeeId: 'ZU5Z' });
  check('employee ID cannot be edited -> 400', r.status === 400, r.status);
  r = await m.patch(zu5a.id, { isActive: false });
  check(
    'isActive cannot be changed through PATCH (use /status) -> 400',
    r.status === 400,
    r.status,
  );
  r = await m.patch(zu5a.id, { passwordHash: 'x' });
  check('passwordHash cannot be set through PATCH -> 400', r.status === 400, r.status);
  r = await m.patch(zu5a.id, { role: 'ADMIN' });
  check('invalid role -> 400', r.status === 400, r.status);
  r = await m.patch(zu5a.id, { email: 'zu5b@flighttalk.test' });
  check('email already used by someone else -> 409', r.status === 409, r.status);
  r = await m.patch(ghostId, { name: 'Nobody' });
  check('PATCH unknown id -> 404', r.status === 404, r.status);
  r = await m.patch(zu5a.id, { role: 'SUPERVISOR' });
  check(
    'promote staff -> supervisor -> 200',
    r.status === 200 && r.json?.user?.role === 'SUPERVISOR',
    r.status,
  );
  const promoted = await loginAs('ZU5A', 'Brand-New9pass');
  r = await api(promoted.jar).list();
  check('a supervisor still cannot use the manager API -> 403', r.status === 403, r.status);
  r = await m.patch(zu5a.id, { role: 'STAFF' });
  check(
    'demote back to staff -> 200',
    r.status === 200 && r.json?.user?.role === 'STAFF',
    r.status,
  );

  // ---- 8. activate / deactivate ------------------------------------------------
  section('8. Deactivate and reactivate');
  const bSession = await loginAs('ZU5B', 'Temp1234');
  check('ZU5B signed in before deactivation', bSession.status === 200, bSession.status);
  r = await m.status(zu5b.id, { isActive: 'false' });
  check('isActive must be a real boolean -> 400', r.status === 400, r.status);
  r = await m.status(zu5b.id, {});
  check('missing isActive -> 400', r.status === 400, r.status);
  r = await m.status(ghostId, { isActive: false });
  check('status of unknown id -> 404', r.status === 404, r.status);
  r = await m.status(emp.EMP001._id, { isActive: false });
  check('a manager cannot deactivate themselves -> 400', r.status === 400, r.status);
  check('...and is still active', (await User.findById(emp.EMP001._id)).isActive === true);

  r = await m.status(zu5b.id, { isActive: false });
  check(
    'deactivate -> 200, isActive false',
    r.status === 200 && r.json?.user?.isActive === false,
    r.status,
  );
  r = await call('/api/auth/me', { jar: bSession.jar });
  check('their existing session stops working IMMEDIATELY -> 401', r.status === 401, r.status);
  r = await call('/api/auth/refresh', { method: 'POST', jar: bSession.jar });
  check('their refresh token no longer renews -> 401', r.status === 401, r.status);
  check(
    'all their refresh tokens are revoked in the database',
    (await RefreshToken.countDocuments({ userId: zu5b.id, revokedAt: null })) === 0,
  );
  r = await loginAs('ZU5B', 'Temp1234');
  check('login with the correct password is refused -> 403', r.status === 403, r.status);
  const auditBefore = await AuditLog.countDocuments({
    entityId: zu5b.id,
    action: 'USER_DEACTIVATED',
  });
  r = await m.status(zu5b.id, { isActive: false });
  check('deactivating again is harmless (idempotent) -> 200', r.status === 200, r.status);
  check(
    '...and is not audited twice',
    (await AuditLog.countDocuments({ entityId: zu5b.id, action: 'USER_DEACTIVATED' })) ===
      auditBefore,
  );
  r = await m.list('?active=false&search=ZU5B');
  check(
    'inactive filter now finds ZU5B',
    r.json?.users?.length === 1 && r.json.users[0].employeeId === 'ZU5B',
  );

  await User.updateOne(
    { _id: zu5b.id },
    { $set: { failedLoginAttempts: 3, lockUntil: new Date(Date.now() + 600_000) } },
  );
  r = await m.status(zu5b.id, { isActive: true });
  check(
    'reactivate -> 200, isActive true',
    r.status === 200 && r.json?.user?.isActive === true,
    r.status,
  );
  check('reactivation clears any lockout', r.json?.user?.isLocked === false);
  r = await loginAs('ZU5B', 'Temp1234');
  check('reactivated user can sign in again -> 200', r.status === 200, r.status);

  // ---- 9. reset password -------------------------------------------------------
  section('9. Reset password');
  const old = await loginAs('ZU5B', 'Temp1234');
  await sleep(1100); // so the old access token predates the reset by >= 1s
  r = await m.reset(emp.EMP001._id, {});
  check('a manager cannot reset their own password here -> 400', r.status === 400, r.status);
  r = await m.reset(zu5b.id, { temporaryPassword: 'weak' });
  check('weak supplied password -> 400', r.status === 400, r.status);
  r = await m.reset(ghostId, {});
  check('reset for unknown id -> 404', r.status === 404, r.status);
  await User.updateOne(
    { _id: zu5b.id },
    { $set: { failedLoginAttempts: 2, lockUntil: new Date(Date.now() + 600_000) } },
  );
  await RateLimit.updateOne(
    { key: 'login:id:ZU5B:unknown' },
    { $set: { count: 99, expiresAt: new Date(Date.now() + 600_000) } },
    { upsert: true },
  );
  r = await m.reset(zu5b.id, {});
  const resetPw = r.json?.temporaryPassword;
  check(
    'reset with empty body generates a password -> 200',
    r.status === 200 && typeof resetPw === 'string',
    r.status,
  );
  check('user is flagged mustChangePassword again', r.json?.user?.mustChangePassword === true);
  r = await call('/api/auth/me', { jar: old.jar });
  check('their old session is dead -> 401', r.status === 401, r.status);
  r = await call('/api/auth/refresh', { method: 'POST', jar: old.jar });
  check('their old refresh token is dead -> 401', r.status === 401, r.status);
  r = await loginAs('ZU5B', 'Temp1234');
  check('old password no longer works -> 401', r.status === 401, r.status);
  await RateLimit.deleteMany({ key: { $regex: /^login:id:ZU5B:/ } });
  await User.updateOne({ _id: zu5b.id }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
  r = await loginAs('ZU5B', resetPw);
  check(
    'new temporary password works -> 200, must change it',
    r.status === 200 && r.json?.user?.mustChangePassword === true,
    r.status,
  );

  await User.updateOne({ _id: zu5b.id }, { $set: { lockUntil: new Date(Date.now() + 600_000) } });
  await RateLimit.updateOne(
    { key: 'login:id:ZU5B:unknown' },
    { $set: { count: 99, expiresAt: new Date(Date.now() + 600_000) } },
    { upsert: true },
  );
  r = await m.reset(zu5b.id, { temporaryPassword: 'Chosen-By-Mgr7' });
  check(
    'reset with a supplied password -> 200 and it is not echoed',
    r.status === 200 && r.json?.temporaryPassword === undefined,
    r.status,
  );
  r = await loginAs('ZU5B', 'Chosen-By-Mgr7');
  check(
    'reset also clears a lockout and the login rate limit -> sign-in works',
    r.status === 200,
    r.status,
  );

  // ---- 10. last active manager -------------------------------------------------
  section('10. The last active manager is protected');
  await clearLoginLimits();
  r = await m.create({
    name: 'Zed Manager',
    employeeId: 'ZU5M',
    email: 'zu5m@flighttalk.test',
    role: 'MANAGER',
    temporaryPassword: 'Manager-Temp1',
  });
  const zu5m = r.json?.user;
  check(
    'manager can create another manager -> 201',
    r.status === 201 && zu5m?.role === 'MANAGER',
    r.status,
  );
  await User.updateOne({ _id: zu5m.id }, { $set: { mustChangePassword: false } });

  const others = await User.find({
    role: ROLES.MANAGER,
    isActive: true,
    employeeId: { $nin: ['EMP001', 'ZU5M'] },
  });
  for (const other of others) {
    parkedManagers.push(other._id);
    await User.updateOne({ _id: other._id }, { $set: { isActive: false } });
  }
  const m2 = await loginAs('ZU5M', 'Manager-Temp1');
  const z = api(m2.jar);
  check(
    'second manager can use the manager API',
    m2.status === 200 && (await z.list()).status === 200,
  );

  r = await m.patch(zu5m.id, { role: 'SUPERVISOR' });
  check(
    'with two managers, one can be demoted -> 200',
    r.status === 200 && r.json?.user?.role === 'SUPERVISOR',
    r.status,
  );
  r = await m.patch(zu5m.id, { role: 'MANAGER' });
  check(
    '...and promoted back -> 200',
    r.status === 200 && r.json?.user?.role === 'MANAGER',
    r.status,
  );

  r = await z.status(emp.EMP001._id, { isActive: false });
  check('manager ZU5M deactivates EMP001 -> 200 (ZU5M remains)', r.status === 200, r.status);
  r = await call('/api/auth/me', { jar: mgr.jar });
  check('EMP001 is locked out at once -> 401', r.status === 401, r.status);
  check(
    'ZU5M is now the only active manager',
    (await User.countDocuments({ role: ROLES.MANAGER, isActive: true })) === 1,
  );

  r = await z.patch(zu5m.id, { role: 'STAFF' });
  check('the last active manager cannot be demoted -> 409', r.status === 409, r.status);
  r = await z.status(zu5m.id, { isActive: false });
  check('the last active manager cannot be deactivated (self) -> 400', r.status === 400, r.status);
  check(
    'ZU5M is still an active MANAGER',
    (await User.findById(zu5m.id)).role === ROLES.MANAGER &&
      (await User.findById(zu5m.id)).isActive,
  );

  r = await z.status(emp.EMP001._id, { isActive: true });
  check('ZU5M reactivates EMP001 -> 200', r.status === 200, r.status);
  const mgr2 = await loginAs('EMP001');
  check('EMP001 can sign in again', mgr2.status === 200, mgr2.status);

  // ---- 11. audit ---------------------------------------------------------------
  section('11. Audit log');
  const ids = (await User.find({ employeeId: TEMP_RX })).map((u) => u._id);
  const count = (action) => AuditLog.countDocuments({ action, entityId: { $in: ids } });
  check('USER_CREATED recorded', (await count('USER_CREATED')) >= 3);
  check('USER_UPDATED recorded', (await count('USER_UPDATED')) >= 3);
  check('USER_DEACTIVATED recorded', (await count('USER_DEACTIVATED')) >= 1);
  check('USER_ACTIVATED recorded', (await count('USER_ACTIVATED')) >= 1);
  check('PASSWORD_RESET recorded', (await count('PASSWORD_RESET')) >= 2);
  const sample = await AuditLog.findOne({ action: 'USER_UPDATED', entityId: zu5a.id }).sort({
    createdAt: 1,
  });
  check(
    'audit entry names the actor and what changed',
    String(sample?.actorId) === String(emp.EMP001._id) && Boolean(sample?.metadata?.changes),
  );
  const everything = JSON.stringify(await AuditLog.find({ entityId: { $in: ids } }));
  check(
    'no password or hash ever lands in the audit log',
    ![zu5aPassword, resetPw, 'Temp1234', 'Chosen-By-Mgr7', 'passwordHash', '$2a$', '$2b$'].some(
      (v) => everything.includes(v),
    ),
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
      console.error('Cleanup failed - check EMP001 is active:', error.message);
    }
    await disconnectDB().catch(() => {});
    console.log(
      `\n${state.failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${state.passed} passed, ${state.failed} failed`,
    );
    process.exit(state.failed === 0 ? 0 : 1);
  });
