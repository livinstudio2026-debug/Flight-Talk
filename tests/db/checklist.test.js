import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearDb, startDb, stopDb } from '../helpers/db.js';
import { assign, makeChecklist, makeRoom, makeUser } from '../helpers/factories.js';

let models;
let svc;
let ctx;

beforeAll(async () => {
  models = await startDb();
  svc = await import('../../src/services/checklistService.js');
});
afterAll(stopDb);

beforeEach(async () => {
  await clearDb(models);
  const manager = await makeUser(models, { role: models.ROLES.MANAGER });
  const staffA = await makeUser(models);
  const staffB = await makeUser(models);
  const room = await makeRoom(models, manager);
  await assign(models, room, staffA, manager);
  await assign(models, room, staffB, manager);
  const items = await makeChecklist(models, room, ['Boarding', 'Refuelling', 'Catering']);
  ctx = { manager, staffA, staffB, room, items };
});

describe('checklist completion', () => {
  it('ticking an item records who and when, and writes an audit entry', async () => {
    const { item, changed } = await svc.completeItem(ctx.staffA, ctx.room, String(ctx.items[0]._id));
    expect(changed).toBe(true);
    expect(item.status).toBe('DONE');
    expect(String(item.completedBy._id)).toBe(String(ctx.staffA._id));
    expect(item.completedAt).toBeInstanceOf(Date);

    const audit = await models.AuditLog.find({ action: 'CHECKLIST_COMPLETED' });
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata.label).toBe('Boarding');
  });

  it('when several people tap the same item at once, exactly one wins and only one audit entry exists', async () => {
    const id = String(ctx.items[1]._id);
    const results = await Promise.all([
      ...Array.from({ length: 5 }, () => svc.completeItem(ctx.staffA, ctx.room, id)),
      ...Array.from({ length: 5 }, () => svc.completeItem(ctx.staffB, ctx.room, id)),
    ]);
    expect(results.filter((r) => r.changed)).toHaveLength(1);

    // Everyone is told the same winner.
    const winners = new Set(results.map((r) => String(r.item.completedBy._id)));
    expect(winners.size).toBe(1);
    expect(await models.AuditLog.countDocuments({ action: 'CHECKLIST_COMPLETED' })).toBe(1);
  });

  it('ticking an already-done item changes nothing', async () => {
    const id = String(ctx.items[0]._id);
    await svc.completeItem(ctx.staffA, ctx.room, id);
    const again = await svc.completeItem(ctx.staffB, ctx.room, id);
    expect(again.changed).toBe(false);
    expect(String(again.item.completedBy._id)).toBe(String(ctx.staffA._id));
  });

  it('an item that belongs to a different room is 404', async () => {
    const other = await makeRoom(models, ctx.manager);
    await expect(svc.completeItem(ctx.staffA, other, String(ctx.items[0]._id))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('malformed item ids are 404', async () => {
    await expect(svc.completeItem(ctx.staffA, ctx.room, 'nope')).rejects.toMatchObject({ status: 404 });
    await expect(svc.completeItem(ctx.staffA, ctx.room, undefined)).rejects.toMatchObject({ status: 404 });
  });

  it('the summary counts done and pending', async () => {
    await svc.completeItem(ctx.staffA, ctx.room, String(ctx.items[0]._id));
    const { summary } = await svc.listChecklist(ctx.room);
    expect(summary).toEqual({ total: 3, done: 1, pending: 2 });
  });
});

describe('checklist undo (manager)', () => {
  it('resets the item and records the reason and who completed it before', async () => {
    const id = String(ctx.items[0]._id);
    await svc.completeItem(ctx.staffA, ctx.room, id);
    const fresh = await svc.undoItem(ctx.manager, ctx.room, id, 'Ticked by mistake');
    expect(fresh.status).toBe('PENDING');
    expect(fresh.completedBy).toBeNull();

    const audit = await models.AuditLog.findOne({ action: 'CHECKLIST_UNDONE' });
    expect(audit.metadata.reason).toBe('Ticked by mistake');
    expect(audit.metadata.previouslyCompletedBy.employeeId).toBe(ctx.staffA.employeeId);
  });

  it('cannot undo an item that is not completed (409)', async () => {
    await expect(
      svc.undoItem(ctx.manager, ctx.room, String(ctx.items[0]._id), 'reason'),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('the item can be completed again after an undo', async () => {
    const id = String(ctx.items[2]._id);
    await svc.completeItem(ctx.staffA, ctx.room, id);
    await svc.undoItem(ctx.manager, ctx.room, id, 'oops');
    const again = await svc.completeItem(ctx.staffB, ctx.room, id);
    expect(again.changed).toBe(true);
    expect(String(again.item.completedBy._id)).toBe(String(ctx.staffB._id));
  });
});
