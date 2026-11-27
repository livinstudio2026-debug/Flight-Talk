/**
 * End-to-end check of Phase 3 against a RUNNING dev server + your Atlas database.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:auth        (BASE_URL=http://localhost:3000 by default)
 *
 * Needs the seed data (npm run seed). It temporarily modifies seeded users EMP102
 * and EMP103 and restores them at the end.
 */
import crypto from 'node:crypto';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import { hashPassword } from '../src/lib/password.js';
import { AuditLog, RateLimit, RefreshToken, User } from '../src/models/index.js';

const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.env.SEED_PASSWORD ?? 'FlightTalk@123';
const NEW_PASSWORD = 'NewPass@456';

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  \u2713 ${name}`);
  } else {
    failed += 1;
    console.log(`  \u2717 ${name}${detail ? `  -> ${detail}` : ''}`);
  }
}
const section = (title) => console.log(`\n${title}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

// ---- tiny HTTP client with a cookie jar ------------------------------------
const newJar = () => new Map();

function storeCookies(jar, res) {
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
}

async function call(path, { method = 'GET', body, jar, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (jar?.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(BASE + path, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  if (jar) storeCookies(jar, res);
  const contentType = res.headers.get('content-type') ?? '';
  const raw = await res.text();
  let json = null;
  if (contentType.includes('json')) {
    try {
      json = JSON.parse(raw);
    } catch {
      /* ignore */
    }
  }
  return { status: res.status, json, text: raw, headers: res.headers, setCookie: res.headers.getSetCookie() };
}

// Where a response sends the browser: HTTP Location header, or Next's meta-refresh fallback.
function redirectTarget(r) {
  const location = r.headers.get('location');
  if (location && r.status >= 300 && r.status < 400) return location;
  const meta = r.text.match(/http-equiv="refresh"[^>]*content="\d+;\s*url=([^"]+)"/i);
  return meta ? meta[1] : '';
}

const login = (identifier, password = PASSWORD, jar = newJar()) =>
  call('/api/auth/login', { method: 'POST', body: { identifier, password }, jar }).then((r) => ({ ...r, jar }));

async function resetState() {
  await RateLimit.deleteMany({ key: { $regex: /^(login:|pwchange:)/ } });
  const hash = await hashPassword(PASSWORD);
  await User.updateOne(
    { employeeId: 'EMP102' },
    { $set: { passwordHash: hash, isActive: true, mustChangePassword: false, passwordChangedAt: null, failedLoginAttempts: 0, lockUntil: null } },
  );
  await User.updateOne(
    { employeeId: 'EMP103' },
    { $set: { isActive: true, mustChangePassword: false, failedLoginAttempts: 0, lockUntil: null } },
  );
}

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }

  await connectDB();
  const seeded = await User.countDocuments({ employeeId: { $in: ['EMP001', 'EMP101', 'EMP102', 'EMP103'] } });
  if (seeded < 4) {
    console.error('Seed users not found. Run:  npm run seed');
    process.exit(1);
  }
  await resetState();

  // ---------------------------------------------------------------------------
  section('1. Login validation and failures');
  let r = await call('/api/auth/me');
  check('GET /api/auth/me without cookie -> 401', r.status === 401, r.status);

  r = await call('/api/auth/login', { method: 'POST', body: { identifier: '', password: '' } });
  check('empty credentials -> 400', r.status === 400, r.status);

  r = await login('EMP101', 'WrongPassword1');
  const wrongPw = r;
  check('wrong password -> 401', r.status === 401, r.status);
  check('no cookies set on failure', r.setCookie.length === 0);

  r = await login('NOBODY999', 'WrongPassword1');
  check('unknown user -> 401', r.status === 401, r.status);
  check('same message for unknown user and wrong password', r.json?.error?.message === wrongPw.json?.error?.message);

  r = await call('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'EMP101', password: PASSWORD },
    headers: { Origin: 'https://evil.example' },
  });
  check('cross-origin login attempt -> 403', r.status === 403, r.status);

  // ---------------------------------------------------------------------------
  section('2. Successful login');
  const staff = await login('EMP101');
  check('valid login (employee ID) -> 200', staff.status === 200, staff.status);
  check('response has user, role STAFF', staff.json?.user?.role === 'STAFF');
  check('password hash never returned', !JSON.stringify(staff.json).toLowerCase().includes('hash'));
  check('access + refresh cookies set', staff.jar.has('ft_access') && staff.jar.has('ft_refresh'));
  check(
    'cookies are HttpOnly + SameSite=Lax',
    staff.setCookie.length === 2 && staff.setCookie.every((c) => /httponly/i.test(c) && /samesite=lax/i.test(c)),
    staff.setCookie.join(' | '),
  );
  check('auth responses are not cacheable', /no-store/.test(staff.headers.get('cache-control') ?? ''));

  const manager = await login('manager@flighttalk.test'); // by email, any case handled
  check('valid login (email) -> 200, role MANAGER', manager.status === 200 && manager.json?.user?.role === 'MANAGER');

  r = await call('/api/auth/me', { jar: staff.jar });
  check('GET /api/auth/me with cookie -> 200 (EMP101)', r.status === 200 && r.json?.user?.employeeId === 'EMP101', r.status);

  // ---------------------------------------------------------------------------
  section('3. Refresh rotation and reuse detection');
  const jar = staff.jar;
  const refreshA = jar.get('ft_refresh');
  r = await call('/api/auth/refresh', { method: 'POST', jar });
  check('refresh -> 200', r.status === 200, r.status);
  const refreshB = jar.get('ft_refresh');
  check('refresh token rotated', refreshB && refreshB !== refreshA);
  r = await call('/api/auth/me', { jar });
  check('session still valid after refresh', r.status === 200, r.status);

  // Pretend token A was rotated long ago (outside the 10s double-click grace window).
  await RefreshToken.updateOne({ tokenHash: sha256(refreshA) }, { $set: { revokedAt: new Date(Date.now() - 60_000) } });
  const thief = newJar();
  thief.set('ft_refresh', refreshA);
  r = await call('/api/auth/refresh', { method: 'POST', jar: thief });
  check('replaying a rotated refresh token -> 401', r.status === 401, r.status);
  r = await call('/api/auth/refresh', { method: 'POST', jar });
  check('...and the whole token family is revoked (legit token B dies too)', r.status === 401, r.status);
  check('stale cookies are cleared on failed refresh', !jar.has('ft_refresh'));

  r = await call('/api/auth/refresh', { method: 'POST' });
  check('refresh without cookie -> 401', r.status === 401, r.status);

  // ---------------------------------------------------------------------------
  section('4. Logout');
  const s2 = await login('EMP101');
  const savedRefresh = s2.jar.get('ft_refresh');
  r = await call('/api/auth/logout', { method: 'POST', jar: s2.jar });
  check('logout -> 200', r.status === 200, r.status);
  check('cookies cleared', !s2.jar.has('ft_access') && !s2.jar.has('ft_refresh'));
  const replay = newJar();
  replay.set('ft_refresh', savedRefresh);
  r = await call('/api/auth/refresh', { method: 'POST', jar: replay });
  check('refresh token is dead after logout -> 401', r.status === 401, r.status);

  // ---------------------------------------------------------------------------
  section('5. Account lockout (5 failures)');
  for (let i = 1; i <= 5; i += 1) {
    r = await login('EMP103', 'WrongPassword1');
    if (i < 5) check(`failed attempt ${i} -> 401`, r.status === 401, r.status);
  }
  check('failed attempt 5 -> 401 (this one locks the account)', r.status === 401, r.status);
  r = await login('EMP103', PASSWORD);
  check('correct password while locked -> 423', r.status === 423, r.status);
  check('lock response includes Retry-After', Boolean(r.headers.get('retry-after')));
  await resetState();
  r = await login('EMP103', PASSWORD);
  check('login works again after lock is cleared', r.status === 200, r.status);

  // ---------------------------------------------------------------------------
  section('6. Inactive accounts');
  const live = await login('EMP103');
  check('EMP103 logged in while active', live.status === 200, live.status);
  await User.updateOne({ employeeId: 'EMP103' }, { $set: { isActive: false } });
  r = await call('/api/auth/me', { jar: live.jar });
  check('deactivation blocks API access immediately -> 401', r.status === 401, r.status);
  r = await call('/api/auth/refresh', { method: 'POST', jar: live.jar });
  check('deactivated user cannot refresh -> 401', r.status === 401, r.status);
  r = await login('EMP103', PASSWORD);
  check('inactive user with correct password -> 403', r.status === 403, r.status);
  r = await login('EMP103', 'WrongPassword1');
  check('inactive user with wrong password -> 401 (status not leaked)', r.status === 401, r.status);
  await resetState();

  // ---------------------------------------------------------------------------
  section('7. Change password');
  const cp = await login('EMP102');
  const oldDevice = newJar();
  for (const [k, v] of cp.jar) oldDevice.set(k, v); // a second "device" with the same session
  await sleep(1100); // so the old access token predates the password change by >= 1s

  r = await call('/api/auth/change-password', { method: 'POST', jar: cp.jar, body: { currentPassword: 'Wrong1234', newPassword: NEW_PASSWORD } });
  check('wrong current password -> 400', r.status === 400, r.status);
  r = await call('/api/auth/change-password', { method: 'POST', jar: cp.jar, body: { currentPassword: PASSWORD, newPassword: 'short' } });
  check('weak new password -> 400', r.status === 400, r.status);
  r = await call('/api/auth/change-password', { method: 'POST', jar: cp.jar, body: { currentPassword: PASSWORD, newPassword: 'alllowercase1' } });
  check('password without uppercase -> 400', r.status === 400, r.status);
  r = await call('/api/auth/change-password', { method: 'POST', jar: cp.jar, body: { currentPassword: PASSWORD, newPassword: PASSWORD } });
  check('new password same as current -> 400', r.status === 400, r.status);
  r = await call('/api/auth/change-password', { method: 'POST', body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } });
  check('change password without session -> 401', r.status === 401, r.status);

  r = await call('/api/auth/change-password', { method: 'POST', jar: cp.jar, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } });
  check('valid change -> 200', r.status === 200, r.status);
  r = await call('/api/auth/me', { jar: cp.jar });
  check('current device stays signed in', r.status === 200, r.status);
  r = await call('/api/auth/me', { jar: oldDevice });
  check('other device access token rejected -> 401', r.status === 401, r.status);
  r = await call('/api/auth/refresh', { method: 'POST', jar: oldDevice });
  check('other device refresh token revoked -> 401', r.status === 401, r.status);
  r = await login('EMP102', PASSWORD);
  check('old password no longer works -> 401', r.status === 401, r.status);
  r = await login('EMP102', NEW_PASSWORD);
  check('new password works -> 200', r.status === 200, r.status);
  await resetState();

  // ---------------------------------------------------------------------------
  section('8. Page protection (proxy + layouts)');
  r = await call('/dashboard');
  check('/dashboard without session -> redirect to /login?next=', /\/login\?next=%2Fdashboard/.test(redirectTarget(r)), `${r.status} ${redirectTarget(r)}`);

  const refreshOnly = newJar();
  const tmp = await login('EMP101');
  refreshOnly.set('ft_refresh', tmp.jar.get('ft_refresh'));
  r = await call('/dashboard', { jar: refreshOnly });
  check('expired access + refresh cookie -> redirect to /refresh', /\/refresh\?next=/.test(redirectTarget(r)), `${r.status} ${redirectTarget(r)}`);

  r = await call('/login');
  check('/login is public -> 200', r.status === 200, r.status);
  check('security headers present (X-Frame-Options DENY)', r.headers.get('x-frame-options') === 'DENY');

  const mgr = await login('EMP001');
  r = await call('/dashboard', { jar: mgr.jar });
  check('manager sees /dashboard -> 200', r.status === 200 && r.text.includes('EMP001'), r.status);
  r = await call('/login', { jar: mgr.jar });
  check('signed-in user visiting /login is redirected away', Boolean(redirectTarget(r)), r.status);

  const stf = await login('EMP101');
  r = await call('/dashboard', { jar: stf.jar });
  check('staff hitting /dashboard -> redirect to /my-flights', /\/my-flights/.test(redirectTarget(r)), `${r.status} ${redirectTarget(r)}`);
  r = await call('/my-flights', { jar: stf.jar });
  check('staff sees /my-flights -> 200', r.status === 200 && r.text.includes('EMP101'), r.status);

  await User.updateOne({ employeeId: 'EMP103' }, { $set: { mustChangePassword: true } });
  const temp = await login('EMP103');
  check('login flags mustChangePassword', temp.json?.user?.mustChangePassword === true);
  r = await call('/dashboard', { jar: temp.jar });
  check('temp-password user is forced to /change-password', /\/change-password/.test(redirectTarget(r)), `${r.status} ${redirectTarget(r)}`);
  r = await call('/change-password', { jar: temp.jar });
  check('/change-password page loads for them -> 200', r.status === 200, r.status);
  await resetState();

  // ---------------------------------------------------------------------------
  section('9. Audit log');
  const [logins, logouts, failures, locks, reuse, pw] = await Promise.all(
    ['LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'ACCOUNT_LOCKED', 'TOKEN_REUSE_DETECTED', 'PASSWORD_CHANGED'].map((action) =>
      AuditLog.countDocuments({ action }),
    ),
  );
  check('LOGIN entries recorded', logins > 0, logins);
  check('LOGOUT entries recorded', logouts > 0, logouts);
  check('LOGIN_FAILED entries recorded', failures > 0, failures);
  check('ACCOUNT_LOCKED entry recorded', locks > 0, locks);
  check('TOKEN_REUSE_DETECTED entry recorded', reuse > 0, reuse);
  check('PASSWORD_CHANGED entry recorded', pw > 0, pw);
}

main()
  .catch((error) => {
    failed += 1;
    console.error('\nTest run crashed:', error);
  })
  .finally(async () => {
    try {
      await resetState();
    } catch {
      /* ignore */
    }
    await disconnectDB().catch(() => {});
    console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${passed} passed, ${failed} failed`);
    process.exit(failed === 0 ? 0 : 1);
  });
