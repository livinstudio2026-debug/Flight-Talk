// Browser-side fetch helpers. Same-origin only (cookies carry the session).

export class ApiClientError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.details = details;
  }
}

let refreshing = null;

/** One shared refresh at a time, so parallel 401s don't rotate the token twice. */
export function refreshSession() {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function goToLogin() {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  // Intentional full-page load: drops stale client state after the session has expired.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${next}`);
}

/**
 * fetch() that silently refreshes the session once on a 401, then retries.
 * Options: `json` (object body), `skipRefresh` (never refresh/redirect).
 */
export async function apiFetch(input, { json, skipRefresh = false, ...init } = {}) {
  const options = {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  };

  let res = await fetch(input, options);
  if (res.status === 401 && !skipRefresh) {
    if (await refreshSession()) {
      res = await fetch(input, options);
    } else {
      goToLogin();
    }
  }
  return res;
}

/** Like apiFetch but returns parsed JSON and throws ApiClientError on non-2xx. */
export async function apiJson(input, options) {
  const res = await apiFetch(input, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const details = data?.error?.details;
    throw new ApiClientError(
      details?.[0]?.message ?? data?.error?.message ?? `Request failed (${res.status})`,
      res.status,
      details,
    );
  }
  return data;
}
