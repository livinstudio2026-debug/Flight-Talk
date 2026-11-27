/**
 * Pure helpers for the chat list in the browser (no React, easy to reason about).
 *
 * A message in the list is either
 *   - confirmed:  { id: '<24 hex>', status: 'sent', ... }  (from the server, REST or Pusher), or
 *   - local:      { id: null, status: 'sending' | 'queued' | 'failed', clientId, localAt, ... }  (optimistic)
 * Confirmed messages sort by id (ids grow with time); local ones wait at the bottom in the order
 * they were typed. When the server confirms a local message it takes its place by `clientId`.
 */

export const MAX_LENGTH = 1000;

/** Local-only states: 'sending' (in flight), 'queued' (no signal, will be sent automatically), 'failed' (server said no). */
export const LOCAL_STATUS = Object.freeze({ SENDING: 'sending', QUEUED: 'queued', FAILED: 'failed' });

/** crypto.randomUUID() only exists on https/localhost; a phone on http://192.168.x.x needs a fallback. */
export function makeClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export const keyOf = (m) => m.clientId ?? m.id;

export function sortMessages(list) {
  return [...list].sort((a, b) => {
    if (a.id && b.id) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    if (a.id) return -1;
    if (b.id) return 1;
    return (a.localAt ?? 0) - (b.localAt ?? 0);
  });
}

/** Insert or replace a message that came from the server. Idempotent: the same message twice is one. */
export function upsertMessage(list, incoming) {
  const confirmed = { ...incoming, status: 'sent', localAt: undefined, error: undefined };
  const index = list.findIndex(
    (m) =>
      (m.id && m.id === incoming.id) || (incoming.clientId && m.clientId === incoming.clientId),
  );
  if (index === -1) return sortMessages([...list, confirmed]);
  const next = list.slice();
  next[index] = confirmed;
  return sortMessages(next);
}

/** Add (or reset to "sending") a local optimistic message. */
export function upsertLocal(list, local) {
  const index = list.findIndex((m) => m.clientId === local.clientId && !m.id);
  if (index === -1) return sortMessages([...list, local]);
  const next = list.slice();
  next[index] = { ...next[index], ...local };
  return next;
}

export const markFailed = (list, clientId, error) =>
  list.map((m) => (m.clientId === clientId && !m.id ? { ...m, status: 'failed', error } : m));

/** No signal: keep the message and send it automatically once the connection is back. */
export const markQueued = (list, clientId) =>
  list.map((m) =>
    m.clientId === clientId && !m.id ? { ...m, status: LOCAL_STATUS.QUEUED, error: undefined } : m,
  );

/**
 * A fetch() that never reached the server rejects with a TypeError (no HTTP status).
 * Anything that carries a numeric status came from the server, so it is a real failure, not "offline".
 */
export const isNetworkError = (error) => !(error && typeof error.status === 'number');

/** Queued local messages in the order they were typed. */
export const queuedMessages = (list) =>
  list.filter((m) => !m.id && m.status === LOCAL_STATUS.QUEUED).sort((a, b) => (a.localAt ?? 0) - (b.localAt ?? 0));

export const removeLocal = (list, clientId) =>
  list.filter((m) => !(m.clientId === clientId && !m.id));

/** Id of the newest confirmed message (what the read pointer and catch-up use). */
export function lastConfirmedId(list) {
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].id) return list[i].id;
  return null;
}

export const firstConfirmedId = (list) => list.find((m) => m.id)?.id ?? null;

/** Is this server message already confirmed in the list? */
export const hasMessage = (list, m) => list.some((x) => x.id === m.id);
