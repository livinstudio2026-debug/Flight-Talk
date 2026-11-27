/**
 * Phase 8 check: checklist template management, over REST.
 *
 *   Terminal 1:  npm run dev
 *   Terminal 2:  npm run test:templates
 *
 * Creates temporary items (labels starting "ZT8 ") and temporary rooms (ZT8A..ZT8C on 2099-04-01).
 * It also reorders and briefly disables your real template items, so it records them first and
 * puts every one back (order and active/disabled state) at the end, even if a check fails.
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
  User,
} from '../src/models/index.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-04-01';
const DEPARTURE = '2099-04-01T12:00:00.000Z';
const ghostId = String(new mongoose.Types.ObjectId());
const startedAt = new Date();
let snapshot = [];

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT8/ });
  const roomIds = rooms.map((r) => r._id);
  await RoomChecklistItem.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await AuditLog.deleteMany({ entity: 'FlightRoom', entityId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });

  await AuditLog.deleteMany({ entity: 'ChecklistTemplate', 'metadata.label': /^zt8 /i });
  await AuditLog.deleteMany({ action: 'TEMPLATE_REORDERED', createdAt: { $gte: startedAt } });
  await ChecklistTemplate.deleteMany({ label: /^zt8 /i });

  // Put the real items back exactly as they were.
  for (const t of snapshot) {
    await ChecklistTemplate.updateOne(
      { _id: t._id },
      { $set: { sortOrder: t.sortOrder, isActive: t.isActive } },
    );
  }
  await RateLimit.deleteMany({ key: { $regex: /^login:/ } });
}

const api = (jar) => ({
  list: (qs = '') => call(`/api/checklist-templates${qs}`, { jar }),
  create: (body) => call('/api/checklist-templates', { method: 'POST', jar, body }),
  patch: (id, body) => call(`/api/checklist-templates/${id}`, { method: 'PATCH', jar, body }),
  del: (id) => call(`/api/checklist-templates/${id}`, { method: 'DELETE', jar }),
  reorder: (body) => call('/api/checklist-templates/reorder', { method: 'PATCH', jar, body }),
  createRoom: (flightNumber) =>
    call('/api/rooms', {
      method: 'POST',
      jar,
      body: {
        flightNumber,
        flightDate: DATE,
        origin: 'CJB',
        destination: 'DXB',
        scheduledDeparture: DEPARTURE,
      },
    }),
});

const activeDocs = () => ChecklistTemplate.find({ isActive: true }).sort({ sortOrder: 1, _id: 1 });
const activeIds = async () => (await activeDocs()).map((t) => String(t._id));
const activeLabels = async () => (await activeDocs()).map((t) => t.label);
const roomLabels = async (roomId) =>
  (await RoomChecklistItem.find({ roomId }).sort({ sortOrder: 1, _id: 1 })).map((i) => i.label);
const countAudit = (action, entityId) => AuditLog.countDocuments({ action, entityId });
const maxSortOrderExcept = async (id) =>
  Math.max(...(await ChecklistTemplate.find({ _id: { $ne: id } })).map((t) => t.sortOrder));

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

  const u = {};
  for (const id of ['EMP001', 'EMP002', 'EMP101']) {
    u[id] = await User.findOne({ employeeId: id });
    if (!u[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  snapshot = (await ChecklistTemplate.find()).map((t) => ({
    _id: t._id,
    sortOrder: t.sortOrder,
    isActive: t.isActive,
  }));
  if (!snapshot.some((t) => t.isActive)) {
    console.error('No active checklist templates. Run:  npm run seed');
    process.exit(1);
  }
  await cleanup();
  await User.updateMany(
    { employeeId: { $in: Object.keys(u) } },
    { $set: { mustChangePassword: false, isActive: true } },
  );

  const anon = api(undefined);
  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const m = api(mgr.jar);
  const sp = api(sup.jar);
  const st = api(s101.jar);
  const zt8Count = () => ChecklistTemplate.countDocuments({ label: /^zt8 /i });

  // ---- 1. unauthenticated ------------------------------------------------------
  section('1. Unauthenticated');
  check('GET -> 401', (await anon.list()).status === 401);
  check('POST -> 401', (await anon.create({ label: 'ZT8 x' })).status === 401);
  check('PATCH -> 401', (await anon.patch(ghostId, { label: 'ZT8 x' })).status === 401);
  check('DELETE -> 401', (await anon.del(ghostId)).status === 401);
  check('PATCH reorder -> 401', (await anon.reorder({ ids: [ghostId] })).status === 401);

  // ---- 2. only managers --------------------------------------------------------
  section('2. Only managers');
  for (const [label, a] of [
    ['supervisor', sp],
    ['staff', st],
  ]) {
    check(`${label} GET -> 403`, (await a.list()).status === 403);
    check(`${label} POST -> 403`, (await a.create({ label: 'ZT8 nope' })).status === 403);
    check(`${label} PATCH -> 403`, (await a.patch(ghostId, { label: 'ZT8 nope' })).status === 403);
    check(`${label} DELETE -> 403`, (await a.del(ghostId)).status === 403);
    check(`${label} reorder -> 403`, (await a.reorder({ ids: await activeIds() })).status === 403);
  }
  check('...and nothing was created', (await zt8Count()) === 0);

  // ---- 3. list -----------------------------------------------------------------
  section('3. List');
  await ChecklistTemplate.create({ label: 'ZT8 off', sortOrder: 9001, isActive: false });
  let r = await m.list();
  check('manager GET -> 200', r.status === 200, r.status);
  check(
    'returns every item, active and disabled',
    r.json?.templates?.length === (await ChecklistTemplate.countDocuments()),
    r.json?.templates?.length,
  );
  const sorted = r.json.templates.every(
    (t, i, a) => i === 0 || a[i - 1].sortOrder <= t.sortOrder,
  );
  check('in checklist order (sortOrder ascending)', sorted);
  check(
    'each item has id, label, description, sortOrder, isActive',
    r.json.templates.every(
      (t) =>
        t.id &&
        typeof t.label === 'string' &&
        typeof t.description === 'string' &&
        typeof t.sortOrder === 'number' &&
        typeof t.isActive === 'boolean',
    ),
  );
  check('no internal fields (_id, __v)', !/"_id"|__v/.test(JSON.stringify(r.json)));
  r = await m.list('?active=true');
  check(
    '?active=true: only active items',
    r.json?.templates?.length > 0 && r.json.templates.every((t) => t.isActive),
  );
  r = await m.list('?active=false');
  check(
    '?active=false: only disabled items (includes the temporary one)',
    r.json?.templates?.some((t) => t.label === 'ZT8 off') && r.json.templates.every((t) => !t.isActive),
  );
  r = await m.list('?active=maybe');
  check('?active=maybe -> 400', r.status === 400, r.status);

  // ---- 4. create: validation ---------------------------------------------------
  section('4. Create: validation');
  const before = await zt8Count();
  const bad = async (name, body) => {
    const res = await m.create(body);
    check(`${name} -> 400`, res.status === 400, `${res.status} ${res.json?.error?.message}`);
  };
  r = await m.create({});
  check('empty body -> 400 with field details', r.status === 400 && Array.isArray(r.json?.error?.details));
  await bad('blank label', { label: '   ' });
  await bad('label is not text', { label: 42 });
  await bad('label over 120 characters', { label: 'ZT8 ' + 'x'.repeat(120) });
  await bad('description over 500 characters', { label: 'ZT8 long', description: 'x'.repeat(501) });
  await bad('unknown field sortOrder', { label: 'ZT8 sneaky', sortOrder: 1 });
  await bad('unknown field isActive', { label: 'ZT8 sneaky', isActive: false });
  check('none of the rejected requests created anything', (await zt8Count()) === before);

  // ---- 5. create ---------------------------------------------------------------
  section('5. Create');
  r = await m.create({ label: '  ZT8 Alpha  ' });
  const alpha = r.json?.template;
  check('create -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  check(
    'label is trimmed, description defaults to empty, item is active',
    alpha?.label === 'ZT8 Alpha' && alpha?.description === '' && alpha?.isActive === true,
    JSON.stringify(alpha),
  );
  check(
    'appended at the end of the checklist',
    alpha.sortOrder > (await maxSortOrderExcept(alpha.id)),
    alpha?.sortOrder,
  );
  r = await m.create({ label: 'ZT8 Beta', description: 'Second test item' });
  const beta = r.json?.template;
  check(
    'second item goes after the first and keeps its description',
    r.status === 201 && beta.sortOrder > alpha.sortOrder && beta.description === 'Second test item',
  );
  const audit = await AuditLog.findOne({ action: 'TEMPLATE_CREATED', entityId: alpha.id });
  check(
    'TEMPLATE_CREATED audit names the actor',
    String(audit?.actorId) === String(u.EMP001._id) && audit?.metadata?.label === 'ZT8 Alpha',
  );
  r = await m.create({ label: 'zt8 ALPHA' });
  check(
    'same label in another case -> 409 with a clear message',
    r.status === 409 && /ZT8 ALPHA/i.test(r.json?.error?.message ?? ''),
    `${r.status} ${r.json?.error?.message}`,
  );
  check(
    '...and no duplicate exists',
    (await ChecklistTemplate.countDocuments({ label: /^zt8 alpha$/i })) === 1,
  );

  // ---- 6. update ---------------------------------------------------------------
  section('6. Edit label / description');
  const orderBefore = alpha.sortOrder;
  r = await m.patch(alpha.id, { label: 'ZT8 Alpha 2', description: 'Edited' });
  check(
    'edit label + description -> 200',
    r.status === 200 && r.json?.template?.label === 'ZT8 Alpha 2' && r.json.template.description === 'Edited',
    `${r.status} ${r.json?.error?.message}`,
  );
  check('position is unchanged by an edit', r.json?.template?.sortOrder === orderBefore);
  const upd = await AuditLog.findOne({ action: 'TEMPLATE_UPDATED', entityId: alpha.id });
  check(
    'TEMPLATE_UPDATED audit records from/to',
    upd?.metadata?.changes?.label?.from === 'ZT8 Alpha' &&
      upd?.metadata?.changes?.label?.to === 'ZT8 Alpha 2',
  );
  const auditsBefore = await countAudit('TEMPLATE_UPDATED', alpha.id);
  r = await m.patch(alpha.id, { label: 'ZT8 Alpha 2' });
  check('patch with no real change -> 200', r.status === 200, r.status);
  check('...and is not audited', (await countAudit('TEMPLATE_UPDATED', alpha.id)) === auditsBefore);
  r = await m.patch(alpha.id, {});
  check('empty patch -> 400', r.status === 400, r.status);
  r = await m.patch(alpha.id, { sortOrder: 1 });
  check('unknown field sortOrder -> 400', r.status === 400, r.status);
  r = await m.patch(alpha.id, { isActive: 'no' });
  check('isActive must be true/false -> 400', r.status === 400, r.status);
  r = await m.patch(alpha.id, { label: '' });
  check('blank label -> 400', r.status === 400, r.status);
  r = await m.patch(alpha.id, { label: 'zt8 beta' });
  check('rename onto another active label -> 409', r.status === 409, r.status);
  r = await m.patch(alpha.id, { label: 'zt8 alpha 2' });
  check('changing only the letter case of its own label is fine -> 200', r.status === 200, r.status);
  await m.patch(alpha.id, { label: 'ZT8 Alpha 2' });
  r = await m.patch('not-an-id', { label: 'ZT8 x' });
  check('malformed id -> 404 (not 500)', r.status === 404, r.status);
  r = await m.patch(ghostId, { label: 'ZT8 x' });
  check('unknown id -> 404', r.status === 404, r.status);

  // ---- 7. disable / enable -----------------------------------------------------
  section('7. Disable and enable');
  r = await m.patch(beta.id, { isActive: false });
  check('PATCH isActive:false -> 200', r.status === 200 && r.json?.template?.isActive === false, r.status);
  check('TEMPLATE_DISABLED audit recorded', (await countAudit('TEMPLATE_DISABLED', beta.id)) === 1);
  r = await m.list('?active=true');
  check('disabled item leaves the active list', !r.json.templates.some((t) => t.id === beta.id));

  r = await m.create({ label: 'ZT8 Gamma' });
  const gamma = r.json?.template;
  r = await m.del(gamma.id);
  check(
    'DELETE -> 200 and the item is only disabled (soft delete)',
    r.status === 200 && r.json?.template?.isActive === false,
    r.status,
  );
  const gDoc = await ChecklistTemplate.findById(gamma.id);
  check('...the record still exists', gDoc && gDoc.isActive === false);
  r = await m.del(gamma.id);
  check('DELETE again -> 200 (harmless)', r.status === 200, r.status);
  check('...and is not audited twice', (await countAudit('TEMPLATE_DISABLED', gamma.id)) === 1);
  r = await m.del('not-an-id');
  check('DELETE malformed id -> 404', r.status === 404, r.status);
  r = await m.del(ghostId);
  check('DELETE unknown id -> 404', r.status === 404, r.status);

  r = await m.patch(gamma.id, { isActive: true });
  check('enable -> 200', r.status === 200 && r.json?.template?.isActive === true, r.status);
  check(
    'an enabled item goes to the END of the checklist',
    r.json?.template?.sortOrder > (await maxSortOrderExcept(gamma.id)),
    r.json?.template?.sortOrder,
  );
  await m.create({ label: 'ZT8 Dup' });
  const dupOff = await ChecklistTemplate.create({ label: 'zt8 dup', sortOrder: 9002, isActive: false });
  r = await m.patch(String(dupOff._id), { isActive: true });
  check('enabling an item whose label is already in use -> 409', r.status === 409, r.status);
  check('...and it stays disabled', (await ChecklistTemplate.findById(dupOff._id)).isActive === false);
  await ChecklistTemplate.deleteOne({ _id: dupOff._id });

  // ---- 8. reorder --------------------------------------------------------------
  section('8. Reorder');
  const ids = await activeIds();
  const rbad = async (name, body, status = 400) => {
    const res = await m.reorder(body);
    check(`${name} -> ${status}`, res.status === status, `${res.status} ${res.json?.error?.message}`);
  };
  await rbad('missing ids', {});
  await rbad('empty list', { ids: [] });
  await rbad('ids not a list', { ids: ids[0] });
  await rbad('malformed id in list', { ids: [...ids.slice(1), 'not-an-id'] });
  await rbad('repeated id', { ids: [...ids.slice(1), ids[1]] });
  await rbad('unknown field', { ids, extra: true });
  await rbad('an active item missing from the list', { ids: ids.slice(0, -1) }, 409);
  await rbad('an unknown id in the list', { ids: [...ids.slice(0, -1), ghostId] }, 409);
  await rbad('a disabled item in the list', { ids: [...ids.slice(0, -1), String(beta.id)] }, 409);
  check('rejected reorders changed nothing', (await activeIds()).join() === ids.join());

  const reversed = [...ids].reverse();
  r = await m.reorder({ ids: reversed });
  check('reorder (reversed) -> 200', r.status === 200, `${r.status} ${r.json?.error?.message}`);
  check('database order matches', (await activeIds()).join() === reversed.join());
  const sortOrders = (await activeDocs()).map((t) => t.sortOrder);
  check(
    'sortOrder is renumbered 1..n',
    sortOrders.every((v, i) => v === i + 1),
    sortOrders.join(),
  );
  r = await m.list('?active=true');
  check('GET list shows the new order', r.json.templates.map((t) => t.id).join() === reversed.join());
  check(
    'TEMPLATE_REORDERED audit recorded',
    (await AuditLog.countDocuments({ action: 'TEMPLATE_REORDERED', createdAt: { $gte: startedAt } })) >= 1,
  );
  r = await m.reorder({ ids: reversed });
  check('same order again -> 200 (idempotent)', r.status === 200, r.status);

  // ---- 9. snapshot rule --------------------------------------------------------
  section('9. Edits only affect FUTURE rooms');
  r = await m.createRoom('ZT8A');
  const roomA = r.json?.room;
  check('create room A -> 201', r.status === 201, `${r.status} ${r.json?.error?.message}`);
  const labelsNow = await activeLabels();
  check(
    'room A has the active items in the current (reordered) order',
    (await roomLabels(roomA.id)).join('|') === labelsNow.join('|') && r.json.checklistItems === labelsNow.length,
  );
  const aBefore = await roomLabels(roomA.id);

  await m.create({ label: 'ZT8 Late' });
  r = await m.createRoom('ZT8B');
  const roomB = r.json?.room;
  check(
    'a NEW item appears in a room created afterwards',
    (await roomLabels(roomB.id)).includes('ZT8 Late') && r.json.checklistItems === aBefore.length + 1,
  );
  check(
    '...but NOT in the existing room',
    (await roomLabels(roomA.id)).join('|') === aBefore.join('|'),
  );

  await m.patch(alpha.id, { label: 'ZT8 Alpha 3', description: 'Renamed later' });
  check(
    'renaming an item does not rename it in existing rooms',
    (await roomLabels(roomA.id)).includes('ZT8 Alpha 2') &&
      !(await roomLabels(roomA.id)).includes('ZT8 Alpha 3') &&
      (await roomLabels(roomB.id)).includes('ZT8 Alpha 2'),
  );

  const late = await ChecklistTemplate.findOne({ label: 'ZT8 Late' });
  await m.del(String(late._id));
  check(
    'disabling an item does not remove it from existing rooms',
    (await roomLabels(roomB.id)).includes('ZT8 Late'),
  );
  r = await m.createRoom('ZT8C');
  check(
    '...but a room created afterwards does not get it',
    !(await roomLabels(r.json.room.id)).includes('ZT8 Late'),
  );

  await m.reorder({ ids: [...(await activeIds())].reverse() });
  check(
    'reordering the template does not reorder existing rooms',
    (await roomLabels(roomA.id)).join('|') === aBefore.join('|'),
  );

  // ---- 10. never zero active items --------------------------------------------
  section('10. The last active item cannot be disabled');
  await ChecklistTemplate.updateMany({}, { $set: { isActive: false } });
  await ChecklistTemplate.updateOne({ label: 'ZT8 Alpha 3' }, { $set: { isActive: true } });
  r = await m.del(alpha.id);
  check('DELETE the only active item -> 409', r.status === 409, `${r.status} ${r.json?.error?.message}`);
  r = await m.patch(alpha.id, { isActive: false });
  check('PATCH isActive:false on it -> 409', r.status === 409, r.status);
  check('...and it is still active', (await ChecklistTemplate.findById(alpha.id)).isActive === true);
  r = await m.create({ label: 'ZT8 Spare' });
  r = await m.del(alpha.id);
  check('with a second active item it can be disabled -> 200', r.status === 200, r.status);
}

process.on('SIGINT', async () => {
  console.log('\nInterrupted: restoring your checklist items...');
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
