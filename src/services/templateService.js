import ChecklistTemplate from '../models/ChecklistTemplate.js';
import { AUDIT_ACTIONS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { recordAudit } from './auditService.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const notFound = () => new ApiError(404, 'Checklist item not found');
const duplicate = (label) =>
  new ApiError(409, `An active checklist item named "${label}" already exists`);

async function findTemplate(id) {
  if (typeof id !== 'string' || !OBJECT_ID.test(id)) throw notFound();
  await connectDB();
  const template = await ChecklistTemplate.findById(id);
  if (!template) throw notFound();
  return template;
}

/** Another ACTIVE item with the same label (case-insensitive)? */
const labelTaken = (label, excludeId) =>
  ChecklistTemplate.exists({
    isActive: true,
    label: new RegExp(`^${escapeRegex(label)}$`, 'i'),
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  });

async function nextSortOrder() {
  const top = await ChecklistTemplate.findOne().sort({ sortOrder: -1 }).select('sortOrder');
  return (top?.sortOrder ?? 0) + 1;
}

/** All items (active and disabled) in checklist order; `active` narrows to one group. */
export async function listTemplates({ active } = {}) {
  await connectDB();
  const filter = active === undefined ? {} : { isActive: active === 'true' };
  return ChecklistTemplate.find(filter).sort({ sortOrder: 1, _id: 1 });
}

/** New items are appended to the end. They only reach rooms created afterwards. */
export async function createTemplate(actor, input) {
  await connectDB();
  if (await labelTaken(input.label)) throw duplicate(input.label);

  const template = await ChecklistTemplate.create({
    label: input.label,
    description: input.description,
    sortOrder: await nextSortOrder(),
    isActive: true,
  });
  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.TEMPLATE_CREATED,
    entity: 'ChecklistTemplate',
    entityId: template._id,
    metadata: { label: template.label },
  });
  return template;
}

/**
 * Edit label/description or disable/enable. Existing rooms are never touched
 * (they hold their own snapshot copy).
 *  - disabling the last active item is refused (every room needs a checklist)
 *  - enabling puts the item at the end and re-checks the label is not already in use
 */
export async function updateTemplate(actor, id, patch) {
  const template = await findTemplate(id);

  const changes = {};
  for (const key of ['label', 'description', 'isActive']) {
    if (patch[key] !== undefined && patch[key] !== template[key]) {
      changes[key] = { from: template[key], to: patch[key] };
    }
  }
  if (Object.keys(changes).length === 0) return template;

  const disabling = changes.isActive?.to === false;
  const enabling = changes.isActive?.to === true;
  const willBeActive = enabling || (template.isActive && !disabling);

  if (willBeActive && (changes.label || enabling)) {
    const label = patch.label ?? template.label;
    if (await labelTaken(label, template._id)) throw duplicate(label);
  }
  if (disabling) {
    const others = await ChecklistTemplate.countDocuments({ isActive: true, _id: { $ne: template._id } });
    if (others === 0) {
      throw new ApiError(409, 'At least one checklist item must stay active, or new rooms would have no checklist');
    }
  }

  const $set = Object.fromEntries(Object.entries(changes).map(([key, { to }]) => [key, to]));
  if (enabling) $set.sortOrder = await nextSortOrder();

  const updated = await ChecklistTemplate.findOneAndUpdate(
    { _id: template._id },
    { $set },
    { returnDocument: 'after', runValidators: true },
  );
  await recordAudit({
    actorId: actor._id,
    action: disabling ? AUDIT_ACTIONS.TEMPLATE_DISABLED : AUDIT_ACTIONS.TEMPLATE_UPDATED,
    entity: 'ChecklistTemplate',
    entityId: template._id,
    metadata: { label: updated.label, changes },
  });
  return updated;
}

/** DELETE is a soft delete: the item is only disabled. Disabling twice is harmless. */
export const disableTemplate = (actor, id) => updateTemplate(actor, id, { isActive: false });

/**
 * `ids` must be exactly the current ACTIVE items, in the new order. If the set differs (someone
 * added/disabled an item meanwhile) nothing changes and the caller must refresh (409).
 */
export async function reorderTemplates(actor, ids) {
  await connectDB();
  const order = ids.map((id) => id.toLowerCase());
  const active = await ChecklistTemplate.find({ isActive: true }).select('_id');
  const activeIds = new Set(active.map((t) => String(t._id)));

  if (order.length !== activeIds.size || order.some((id) => !activeIds.has(id))) {
    throw new ApiError(409, 'The checklist changed while you were editing. Refresh and try again.');
  }

  await ChecklistTemplate.bulkWrite(
    order.map((id, index) => ({
      updateOne: { filter: { _id: id }, update: { $set: { sortOrder: index + 1 } } },
    })),
  );
  await recordAudit({
    actorId: actor._id,
    action: AUDIT_ACTIONS.TEMPLATE_REORDERED,
    entity: 'ChecklistTemplate',
    metadata: { order },
  });
  return listTemplates();
}
