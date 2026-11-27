import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearDb, startDb, stopDb } from '../helpers/db.js';
import { assign, makeRoom, makeUser } from '../helpers/factories.js';

let models;
let access;
let ctx;

beforeAll(async () => {
  models = await startDb();
  access = await import('../../src/lib/access.js');
});
afterAll(stopDb);

beforeEach(async () => {
  await clearDb(models);
  const { ROLES } = models;
  const manager = await makeUser(models, { role: ROLES.MANAGER });
  const supervisor = await makeUser(models, { role: ROLES.SUPERVISOR });
  const assigned = await makeUser(models);
  const outsider = await makeUser(models);
  const removed = await makeUser(models);
  const room = await makeRoom(models, manager);
  await assign(models, room, assigned, manager);
  await assign(models, room, removed, manager, { removedAt: new Date() });
  ctx = { manager, supervisor, assigned, outsider, removed, room, id: String(room._id) };
});

const status = async (promise) => {
  try {
    await promise;
    return 200;
  } catch (error) {
    return error.status;
  }
};

describe('requireRole', () => {
  const statusOf = (fn) => {
    try {
      fn();
      return 200;
    } catch (error) {
      return error.status;
    }
  };

  it('lets a listed role through and refuses everyone else with 403', () => {
    const { ROLES } = models;
    expect(statusOf(() => access.requireRole(ctx.manager, ROLES.MANAGER))).toBe(200);
    expect(statusOf(() => access.requireRole(ctx.assigned, ROLES.MANAGER, ROLES.SUPERVISOR))).toBe(403);
    expect(statusOf(() => access.requireRole(null, ROLES.MANAGER))).toBe(403);
  });
});

describe('requireRoomAccess: live room', () => {
  it('manager and supervisor can read and write any room', async () => {
    for (const user of [ctx.manager, ctx.supervisor]) {
      expect(await status(access.requireRoomAccess(user, ctx.id))).toBe(200);
      expect(await status(access.requireRoomAccess(user, ctx.id, { write: true }))).toBe(200);
    }
  });

  it('an assigned staff member can read and write', async () => {
    const result = await access.requireRoomAccess(ctx.assigned, ctx.id, { write: true });
    expect(String(result.room._id)).toBe(ctx.id);
    expect(result.membership).toBeTruthy();
  });

  it('an unassigned staff member gets 404, the same as for a room that does not exist', async () => {
    expect(await status(access.requireRoomAccess(ctx.outsider, ctx.id))).toBe(404);
    expect(await status(access.requireRoomAccess(ctx.outsider, '64b64b64b64b64b64b64b64b'))).toBe(404);
  });

  it('a staff member who was removed from the room gets 404 straight away', async () => {
    expect(await status(access.requireRoomAccess(ctx.removed, ctx.id))).toBe(404);
  });

  it('malformed ids are 404, never a server error', async () => {
    for (const bad of ['', 'abc', '{"$ne":null}', undefined, 123, null]) {
      expect(await status(access.requireRoomAccess(ctx.manager, bad))).toBe(404);
    }
  });
});

describe('requireRoomAccess: archived and deleted rooms', () => {
  it('archived rooms are read-only for managers (write -> 409) and hidden from staff', async () => {
    await models.FlightRoom.updateOne(
      { _id: ctx.room._id },
      { $set: { status: 'ARCHIVED', archivedAt: new Date(), archivedBy: ctx.manager._id } },
    );
    expect(await status(access.requireRoomAccess(ctx.manager, ctx.id))).toBe(200);
    expect(await status(access.requireRoomAccess(ctx.manager, ctx.id, { write: true }))).toBe(409);
    expect(
      await status(access.requireRoomAccess(ctx.manager, ctx.id, { write: true, allowArchivedWrite: true })),
    ).toBe(200);
    expect(await status(access.requireRoomAccess(ctx.assigned, ctx.id))).toBe(404);
  });

  it('soft-deleted rooms are 404 for everyone, managers included', async () => {
    await models.FlightRoom.updateOne({ _id: ctx.room._id }, { $set: { deletedAt: new Date() } });
    for (const user of [ctx.manager, ctx.supervisor, ctx.assigned]) {
      expect(await status(access.requireRoomAccess(user, ctx.id))).toBe(404);
    }
  });
});
