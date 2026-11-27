import Pusher from 'pusher';
import { env } from '../env.js';

/**
 * Server-side Pusher access (Route Handlers and services only; never import this in the browser).
 *
 * Serverless rules: the instance is cached on globalThis (hot instances reuse it), nothing else is
 * kept in memory, and publishing NEVER throws into the request path: the database write already
 * succeeded, so a Pusher hiccup is logged and the request carries on.
 */
const MAX_PAYLOAD_BYTES = 9_000; // Pusher's limit is 10 KB per event
let warnedNotConfigured = false;

export function isPusherConfigured() {
  return Boolean(env.PUSHER_APP_ID && env.PUSHER_KEY && env.PUSHER_SECRET && env.PUSHER_CLUSTER);
}

export function getPusher() {
  if (!isPusherConfigured()) return null;
  globalThis.__flightTalkPusher ??= new Pusher({
    appId: env.PUSHER_APP_ID,
    key: env.PUSHER_KEY,
    secret: env.PUSHER_SECRET,
    cluster: env.PUSHER_CLUSTER,
    useTLS: true,
  });
  return globalThis.__flightTalkPusher;
}

function warnNotConfigured() {
  if (warnedNotConfigured) return;
  warnedNotConfigured = true;
  console.warn('[pusher] not configured (PUSHER_* variables missing): real-time events are skipped.');
}

/**
 * Triggers one event on one or more channels. Resolves to true when Pusher accepted it, false
 * otherwise. Never rejects.
 */
export async function publish(channels, event, payload) {
  const pusher = getPusher();
  if (!pusher) {
    warnNotConfigured();
    return false;
  }
  const list = [...new Set([channels].flat())].filter(Boolean);
  if (list.length === 0) return false;

  try {
    const bytes = new TextEncoder().encode(JSON.stringify(payload ?? {})).length;
    if (bytes > MAX_PAYLOAD_BYTES) {
      console.error(`[pusher] ${event} payload is ${bytes} bytes (limit ${MAX_PAYLOAD_BYTES}); not sent`);
      return false;
    }
    await pusher.trigger(list, event, payload ?? {});
    return true;
  } catch (error) {
    console.error(`[pusher] failed to publish ${event}:`, error.message);
    return false;
  }
}

/**
 * Closes every open connection of a user. Their browser reconnects by itself, and every channel
 * subscription is authorized again, so anything they may no longer see is now refused.
 * (Pusher only terminates connections that completed user authentication: /api/pusher/user-auth.)
 */
export async function terminateUserConnections(userId) {
  const pusher = getPusher();
  if (!pusher) return false;
  try {
    await pusher.terminateUserConnections(String(userId));
    return true;
  } catch (error) {
    console.error('[pusher] failed to terminate user connections:', error.message);
    return false;
  }
}
