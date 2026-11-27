import AuditLog from '../models/AuditLog.js';

/** Writes an audit record. Never throws: an audit hiccup must not break the request. */
export async function recordAudit({ actorId = null, action, entity, entityId = null, metadata = {} }) {
  try {
    await AuditLog.create({ actorId, action, entity, entityId, metadata });
  } catch (error) {
    console.error(`[audit] failed to record ${action}:`, error.message);
  }
}
