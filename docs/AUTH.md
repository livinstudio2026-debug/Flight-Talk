# Authentication (Phase 3)

## Flow
| Endpoint | What it does |
|---|---|
| `POST /api/auth/login` | `{ identifier, password }` (employee ID or email). Sets `ft_access` (15 min JWT) and `ft_refresh` (7 day opaque token) as httpOnly, SameSite=Lax cookies (`Secure` in production). |
| `POST /api/auth/refresh` | Rotates the refresh token. Only the SHA-256 hash is stored in `refreshTokens`. Replaying an already-rotated token revokes the whole family. |
| `POST /api/auth/logout` | Revokes the token family, clears both cookies. |
| `GET /api/auth/me` | Current user (401 if the access cookie is missing/invalid/expired or the user is inactive). |
| `POST /api/auth/change-password` | Verifies current password, applies policy, revokes all other sessions, keeps this device signed in. |

Error shape: `{ "error": { "message": "...", "details": [{ "field", "message" }] } }`.

## Security measures
- bcryptjs cost 12; policy: 8+ chars, upper + lower + digit, max 72 bytes.
- Login rate limits in MongoDB (`rateLimits`): 30 / 15 min per IP, and 10 / 15 min per **IP + identifier** (so a stranger cannot use up the real employee's attempts).
- Lockout is keyed on **account + IP** (`login:lock:<userId>:<ip>`): 5 wrong passwords from one IP lock only that IP for 15 minutes (HTTP 423). The real employee, on a different IP, can still sign in.
- Account-wide ceiling: 30 consecutive failures from any IPs lock the whole account for 15 minutes (stops many-IP guessing). A success resets the counter.
- A manager clears every lock with **Unlock** on the Staff page (`POST /api/users/{id}/unlock`, audited as `ACCOUNT_UNLOCKED`). A password reset also lifts them.
- Same error for unknown user and wrong password, plus a dummy bcrypt compare to equalise timing. "Account deactivated" (403) is only revealed after a correct password.
- Same-origin check on every state-changing auth route (Origin must match Host), on top of SameSite=Lax. No CORS headers are sent.
- Access tokens are rejected if the user is deactivated or changed their password after the token was issued (checked against the DB on every authenticated call).
- Security headers in `next.config.mjs`: nosniff, X-Frame-Options DENY, Referrer-Policy, COOP, Permissions-Policy (microphone allowed for voice notes), HSTS in production. A Content-Security-Policy is deferred to Phase 15.
- Audit log: `LOGIN`, `LOGOUT`, `LOGIN_FAILED`, `ACCOUNT_LOCKED` (metadata `scope`: `ip` or `account`), `ACCOUNT_UNLOCKED`, `TOKEN_REUSE_DETECTED`, `PASSWORD_CHANGED`.

## Pages and the proxy
`src/proxy.js` (Next.js 16's replacement for `middleware.js`) is only a coarse gate:
valid signed access cookie -> continue; expired access but refresh cookie present -> `/refresh?next=...` (silent renew); otherwise -> `/login?next=...`.
Public pages: `/login`, `/refresh`, `/status`. The `(app)` layout re-checks the user against the database (the authoritative check), forces `/change-password` when `mustChangePassword` is set, and `/dashboard` vs `/my-flights` redirect by role.

Client: `src/lib/apiClient.js` (`apiFetch`/`apiJson` refresh once on 401 and retry), `AuthProvider` + `useAuth()`.

## Known limits
- Access tokens are stateless for up to 15 minutes after logout (revocation is enforced at refresh and on password change/deactivation).
- Two browser tabs refreshing in the same instant can cause one to be signed out (the loser of the race gets 401).
- Forgot/reset password by email is optional in the guide and not built (no email provider yet); managers reset passwords (Phase 5, see `USERS.md`).
- Lockout abuse is closed: guessing wrong passwords for someone else's employee ID only locks the guesser's own IP. Residual risk: two people behind one shared IP (e.g. one office network) share an IP lockout; a manager can unlock instantly. An attacker rotating through 6+ IP addresses can still reach the account-wide ceiling (30 failures) and lock the account for 15 minutes; this costs far more effort than before, every lock is audited, and a manager unlocks in one click.
- Behind a proxy the client IP comes from `x-forwarded-for` (Vercel sets it); do not expose the app directly without a proxy that overwrites that header.
