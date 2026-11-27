// Plain constants (no imports) - safe for the proxy, server and client bundles.
export const ACCESS_COOKIE = 'ft_access';
export const REFRESH_COOKIE = 'ft_refresh';

export const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export const BCRYPT_COST = 12;
export const MAX_FAILED_LOGINS = 5; // failures from ONE IP for ONE account before that IP is locked out
export const MAX_ACCOUNT_FAILED_LOGINS = 30; // failures from ANY IP (consecutive) before the whole account locks
export const LOCK_MINUTES = 15;
export const REFRESH_REUSE_GRACE_MS = 10_000; // tolerate a near-simultaneous double refresh

export const JWT_ISSUER = 'flight-talk';
export const JWT_AUDIENCE = 'flight-talk-web';
