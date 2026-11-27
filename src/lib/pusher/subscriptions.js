/**
 * Reference-counted channel subscriptions for the browser.
 *
 * pusher-js hands every caller the SAME channel object, and `unsubscribe` closes it for everyone.
 * Counting users per channel means one component leaving never kills another one's feed.
 */
const counts = new Map();

export function acquireChannel(pusher, name) {
  counts.set(name, (counts.get(name) ?? 0) + 1);
  return pusher.subscribe(name);
}

export function releaseChannel(pusher, name) {
  const left = (counts.get(name) ?? 1) - 1;
  if (left > 0) {
    counts.set(name, left);
    return;
  }
  counts.delete(name);
  pusher.unsubscribe(name);
}

export function resetSubscriptions() {
  counts.clear();
}

/** Did a `pusher:subscription_error` mean "the server said no" (HTTP 403)? */
export function isAccessDenied(info) {
  if (!info) return false;
  if (info.status === 403) return true;
  // Our custom authorizer reports the status inside the message: "... (HTTP 403)".
  return typeof info.error === 'string' && /\(HTTP 403\)/.test(info.error);
}
