/**
 * Saves queued TEXT messages in the browser so they survive a refresh or a closed tab while
 * the phone has no signal. (Voice notes and photos stay in memory only: they are too large.)
 * Storage is passed in so this stays pure and testable; every access is wrapped because
 * localStorage can be blocked or full.
 */
const PREFIX = 'ft-outbox:v1:';
export const MAX_OUTBOX = 50;

export const outboxKey = (userId, roomId) => `${PREFIX}${userId}:${roomId}`;

/** Only text can be persisted: keep exactly what is needed to send it again. */
export function toOutboxItems(queued) {
  return queued
    .filter((m) => m.type === 'TEXT')
    .slice(-MAX_OUTBOX)
    .map((m) => ({
      clientId: m.clientId,
      body: m.body,
      mentions: m.mentions ?? [],
      replyTo: m.replyTo ?? null,
      createdAt: m.createdAt,
      localAt: m.localAt,
    }));
}

export function readOutbox(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((i) => i && typeof i.clientId === 'string' && typeof i.body === 'string')
      : [];
  } catch {
    return [];
  }
}

export function writeOutbox(storage, key, items) {
  try {
    if (items.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(items));
  } catch {
    /* storage unavailable: the in-memory queue still works */
  }
}
