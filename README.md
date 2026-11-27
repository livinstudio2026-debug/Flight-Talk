# Flight Talk

Real-time communication and ground-operation coordination for airline ground staff. One flight = one
room with a team, a checklist of turnaround operations, and chat (text, voice notes, photos, @tags, replies).
Managers and supervisors watch every flight on a live board; the system flags flights at risk of leaving late.

developed by Livinkumar as Leo Web Developer and Tutor

Next.js (App Router) · MongoDB Atlas (Mongoose) · Pusher Channels · Cloudinary · Zod · Vitest

## Features

| Area | What it does |
|---|---|
| Accounts and roles | Manager / Supervisor / Staff, server-side permissions, temporary passwords, deactivation, **manager "Unlock account"** |
| Flight rooms | Create per flight and date, assign staff, archive, searchable read-only history |
| Checklist | Manager-editable template copied into each room; atomic ticking (one winner), manager undo with reason |
| Chat | Text, voice notes (60 s), photos, @tags, replies, unread badges, live delivery |
| **Poor-signal mode** | Messages sent without signal are queued ("Offline – will send"), saved in the browser, and sent in order when the connection returns, without duplicates |
| Monitoring | Live dashboard, delay-risk rule (inside 60 min of departure with under 75% done, or past departure), notifications |
| Safety | bcrypt, httpOnly cookies, rotating refresh tokens, per-IP lockout, rate limits, CSRF origin check, private signed media, audit log |

## Quick start

Requires Node >= 22.12.

```bash
npm install
cp .env.example .env.local     # fill in MONGODB_URI (see below); Pusher/Cloudinary can wait
npm run seed                   # development/demo database only: indexes + demo accounts + sample room SA849
npm run dev                    # http://localhost:3000
```

MongoDB Atlas: create a database user, allow your IP (Network Access), copy the connection string from
Connect → Drivers and add the database name `flight-talk`. URL-encode special characters in the password.

## Demo accounts (development database only)

Password: `FlightTalk@123`

| Role | Employee ID | Email |
|---|---|---|
| Manager | EMP001 | manager@flighttalk.test |
| Supervisor | EMP002 | supervisor@flighttalk.test |
| Staff (Arun / Bala / Charan) | EMP101 / EMP102 / EMP103 | arun@ / bala@ / charan@flighttalk.test |

**Never leave these on a live site.** `npm run seed` refuses to run with `NODE_ENV=production`, and
`npm run seed:lock` forces every demo account to choose a new password at next sign-in.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | **Automated tests** (Vitest, in-memory MongoDB, no setup). `test:unit` = no database, `test:coverage` = with coverage |
| `npm run lint` / `format` | ESLint / Prettier |
| `npm run seed` | Create missing indexes/users/template/sample room; never overwrites; refuses in production |
| `npm run seed:reset` | Wipe all collections, then seed (refuses in production) |
| `npm run seed:lock` | Go-live helper: force a password change on the seeded accounts |
| `npm run db:verify` | Check collections, indexes, schema drift, seed counts |
| `npm run test:<feature>` | End-to-end scripts against a running dev server (`auth`, `rbac`, `users`, `rooms`, `allocation`, `templates`, `checklist`, `realtime`, `chat`, `voice`, `images`, `mentions`, `replies`, `dashboard`, `archives`) |

## Documentation

| Document | Contents |
|---|---|
| [docs/API.md](docs/API.md) | Every endpoint: method, path, who may call it, purpose |
| [docs/ER_DIAGRAM.md](docs/ER_DIAGRAM.md) | Collections and relationships (diagram + design decisions) |
| [docs/ROLES_AND_PERMISSIONS.md](docs/ROLES_AND_PERMISSIONS.md) | What each role can do, room-access rules, account safety rules |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | 8-minute walkthrough of flight SA849 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Vercel + Atlas + Pusher + Cloudinary, env variables, go-live checklist |
| [docs/TESTING.md](docs/TESTING.md) · [docs/MANUAL_TESTING.md](docs/MANUAL_TESTING.md) | Automated, CI and click-through testing |
| docs/AUTH · RBAC · USERS · ROOMS · ALLOCATION · CHECKLIST_* · REALTIME · CHAT · VOICE · DASHBOARD · ARCHIVES · DATABASE | Design notes per feature |

## Continuous integration

`.github/workflows/ci.yml` runs lint, the Vitest suite and a production build on every push and pull request.
