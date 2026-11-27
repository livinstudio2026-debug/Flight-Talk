# Testing

Three layers.

## 1. Automated tests: Vitest (runs in CI on every push)

```bash
npm install
npm test               # all unit + in-memory-database tests
npm run test:unit      # pure logic only (no database, runs in a second)
npm run test:coverage  # with a coverage report
```

| File | What it proves |
|---|---|
| `tests/unit/chat.test.js` | Message list rules, idempotent merge, **offline queue** states (`queued` vs `failed`) |
| `tests/unit/outbox.test.js` | Queued text is saved/restored from browser storage; corrupt or blocked storage never throws |
| `tests/unit/password-and-monitor.test.js` | Password policy, generated passwords, the **delay rule** (red card), @tag matching |
| `tests/unit/seed-safety.test.js` | The seed script **refuses to run in production** |
| `tests/db/checklist.test.js` | Ticking is atomic: 10 simultaneous taps → exactly one winner, one audit entry; undo rules |
| `tests/db/access.test.js` | Room-access matrix: manager / supervisor / assigned / removed / outsider × active / archived / deleted |
| `tests/db/rateLimit.test.js` | Rate limiter window, burst safety, prefix clearing |
| `tests/db/auth-lockout.test.js` | **Lockout fix**: per-IP lock, real employee unaffected, account-wide ceiling, manager unlock, audit |

The `tests/db` files start a throw-away MongoDB with `mongodb-memory-server` (the first run downloads the
`mongod` binary, about 100 MB, then it is cached). No Atlas account or `.env.local` is needed.

## 2. Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: **lint → tests → production build**.
The build uses placeholder environment values, so it needs no secrets.

## 3. End-to-end scripts (against a running server)

Older scripts in `scripts/test-*.js` drive the real HTTP API (cookies, rate limits, Pusher, Cloudinary).
They need `npm run dev` in another terminal and a seeded database (`npm run seed`):

```bash
npm run dev            # terminal 1
npm run test:auth      # terminal 2: also test:rbac, test:users, test:rooms, test:allocation, test:templates,
                       # test:checklist, test:chat, test:mentions, test:replies, test:images, test:voice,
                       # test:realtime, test:dashboard, test:archives
```

They modify data in the database named by `MONGODB_URI`, so use a development database, never the live one.
The step-by-step manual checks for every feature are in [MANUAL_TESTING.md](MANUAL_TESTING.md).
