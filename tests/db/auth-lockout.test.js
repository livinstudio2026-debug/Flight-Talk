import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDb, startDb, stopDb } from '../helpers/db.js';
import { PASSWORD, makeUser } from '../helpers/factories.js';

// Cheap bcrypt for the app's own hashing (user creation in tests uses the test hash).
vi.mock('../../src/lib/authConfig.js', async (importOriginal) => ({
  ...(await importOriginal()),
  BCRYPT_COST: 4,
}));

let models;
let auth;
let users;
let manager;
let employee;

const ATTACKER = '203.0.113.66';
const EMPLOYEE_IP = '198.51.100.7';

const tryLogin = async (identifier, password, ip) => {
  try {
    await auth.login({ identifier, password }, { ip });
    return 200;
  } catch (error) {
    return error.status;
  }
};
const guess = async (ip, times) => {
  const codes = [];
  for (let i = 0; i < times; i += 1) codes.push(await tryLogin(employee.employeeId, 'Wrong-Guess1', ip));
  return codes;
};

beforeAll(async () => {
  models = await startDb();
  auth = await import('../../src/services/authService.js');
  users = await import('../../src/services/userService.js');
});
afterAll(stopDb);

beforeEach(async () => {
  await clearDb(models);
  manager = await makeUser(models, { role: models.ROLES.MANAGER });
  employee = await makeUser(models);
});

describe('sign-in basics', () => {
  it('accepts the right password by employee ID or email, case-insensitively', async () => {
    expect(await tryLogin(employee.employeeId.toLowerCase(), PASSWORD, EMPLOYEE_IP)).toBe(200);
    expect(await tryLogin(employee.email.toUpperCase(), PASSWORD, EMPLOYEE_IP)).toBe(200);
  });

  it('gives the same 401 for a wrong password and an unknown user', async () => {
    expect(await tryLogin(employee.employeeId, 'Nope-Nope1', EMPLOYEE_IP)).toBe(401);
    expect(await tryLogin('NOBODY', 'Nope-Nope1', EMPLOYEE_IP)).toBe(401);
  });

  it('a deactivated account is only told so after the correct password', async () => {
    await models.User.updateOne({ _id: employee._id }, { $set: { isActive: false } });
    expect(await tryLogin(employee.employeeId, 'Wrong-Guess1', EMPLOYEE_IP)).toBe(401);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(403);
  });
});

describe('lockout is per account + IP (a stranger cannot lock the real employee out)', () => {
  it('5 wrong guesses from one IP lock that IP: the 6th attempt is 423 even with the right password', async () => {
    const codes = await guess(ATTACKER, 5);
    expect(codes).toEqual([401, 401, 401, 401, 401]);
    expect(await tryLogin(employee.employeeId, PASSWORD, ATTACKER)).toBe(423);
  });

  it('...while the real employee on another IP can still sign in', async () => {
    await guess(ATTACKER, 8);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(200);
  });

  it('the attacker burning through attempts does not use up the employee\'s own attempts', async () => {
    await guess(ATTACKER, 15); // well past the 10-per-identifier throttle, from the attacker's IP only
    const own = [];
    for (let i = 0; i < 3; i += 1) own.push(await tryLogin(employee.employeeId, 'Typo-Typo1', EMPLOYEE_IP));
    expect(own).toEqual([401, 401, 401]);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(200);
  });

  it('a successful sign-in clears that IP\'s failure count', async () => {
    await guess(EMPLOYEE_IP, 4);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(200);
    expect(await guess(EMPLOYEE_IP, 4)).toEqual([401, 401, 401, 401]); // counting from zero again
  });

  it('writes one ACCOUNT_LOCKED audit entry with scope "ip"', async () => {
    await guess(ATTACKER, 6);
    const entries = await models.AuditLog.find({ action: 'ACCOUNT_LOCKED', entityId: employee._id });
    expect(entries).toHaveLength(1);
    expect(entries[0].metadata).toMatchObject({ scope: 'ip', ip: ATTACKER });
  });

  it('the account itself is not marked locked by a single attacker', async () => {
    await guess(ATTACKER, 6);
    const fresh = await models.User.findById(employee._id);
    expect(fresh.lockUntil).toBeNull();
  });
});

describe('account-wide ceiling (guessing from many IPs)', () => {
  it('locks the whole account once the ceiling is reached, for every IP', async () => {
    await models.User.updateOne({ _id: employee._id }, { $set: { failedLoginAttempts: 29 } });
    expect(await tryLogin(employee.employeeId, 'Wrong-Guess1', '192.0.2.1')).toBe(401);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(423);
    const entries = await models.AuditLog.find({ action: 'ACCOUNT_LOCKED' });
    expect(entries.some((e) => e.metadata.scope === 'account')).toBe(true);
  });
});

describe('manager unlock', () => {
  it('clears an IP lockout so the employee can sign in from that IP again', async () => {
    await guess(EMPLOYEE_IP, 5);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(423);

    await users.unlockUser(manager, String(employee._id));
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(200);
  });

  it('clears an account-wide lock too', async () => {
    await models.User.updateOne(
      { _id: employee._id },
      { $set: { lockUntil: new Date(Date.now() + 600_000), failedLoginAttempts: 7 } },
    );
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(423);

    const updated = await users.unlockUser(manager, String(employee._id));
    expect(updated.lockUntil).toBeNull();
    expect(updated.failedLoginAttempts).toBe(0);
    expect(await tryLogin(employee.employeeId, PASSWORD, EMPLOYEE_IP)).toBe(200);
  });

  it('is audited with who unlocked whom', async () => {
    await users.unlockUser(manager, String(employee._id));
    const entry = await models.AuditLog.findOne({ action: 'ACCOUNT_UNLOCKED' });
    expect(String(entry.actorId)).toBe(String(manager._id));
    expect(String(entry.entityId)).toBe(String(employee._id));
  });

  it('unknown or malformed ids are 404', async () => {
    await expect(users.unlockUser(manager, '64b64b64b64b64b64b64b64b')).rejects.toMatchObject({ status: 404 });
    await expect(users.unlockUser(manager, 'not-an-id')).rejects.toMatchObject({ status: 404 });
  });

  it('the staff list shows IP-locked accounts as locked', async () => {
    await guess(EMPLOYEE_IP, 5);
    const { users: rows } = await users.listUsers({ page: 1, limit: 50 });
    const row = rows.find((u) => String(u._id) === String(employee._id));
    expect(row.isIpLocked).toBe(true);
    const clean = rows.find((u) => String(u._id) === String(manager._id));
    expect(clean.isIpLocked).toBe(false);
  });
});

describe('password reset also lifts lockouts', () => {
  it('a manager reset lets the employee in straight away', async () => {
    await guess(EMPLOYEE_IP, 5);
    const { temporaryPassword } = await users.resetUserPassword(manager, String(employee._id));
    expect(await tryLogin(employee.employeeId, temporaryPassword, EMPLOYEE_IP)).toBe(200);
  });
});
