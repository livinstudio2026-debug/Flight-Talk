# Roles and permissions

Three roles. Every rule is enforced **on the server** (`requireRole`, `requireRoomAccess`); hiding a
button in the UI is only cosmetic. See [RBAC.md](RBAC.md) for how the checks are built.

| Capability | Manager | Supervisor | Staff |
|---|:---:|:---:|:---:|
| Sign in, change own password | ✓ | ✓ | ✓ |
| Create / edit / deactivate accounts, reset passwords | ✓ | | |
| **Unlock a locked account** | ✓ | | |
| Edit the checklist template | ✓ | | |
| Create and edit flight rooms | ✓ | ✓ | |
| Assign / remove people in a room | ✓ | | |
| Archive a room | ✓ | | |
| See **every** active room | ✓ | ✓ | only rooms they are assigned to |
| Live monitoring board and dashboard | ✓ | ✓ | |
| Tick a checklist item | ✓ | ✓ | ✓ (assigned rooms) |
| **Undo** a ticked item (reason required) | ✓ | | |
| Chat: text, voice, photos, @tags, replies | ✓ | ✓ | ✓ (assigned rooms) |
| Browse archives and history (read-only) | ✓ | ✓ | |
| Delete an archive | ✓ | | |
| Receive notifications (assigned, removed, archived, @tagged) | | ✓ | ✓ |

## Room access in detail

| Caller | Active room | Archived room | Deleted / unknown / bad id |
|---|---|---|---|
| Manager, Supervisor | read + write | read only (write → 409) | 404 |
| Staff, currently assigned | read + write | 404 | 404 |
| Staff, not assigned or removed | 404 | 404 | 404 |

Staff always get the **same 404** for "not yours" and "does not exist", so room numbers cannot be probed.
Removing someone takes effect on their very next request, and their live connection is closed.

## Account safety rules

- The system always keeps **at least one active manager** (the last one cannot be demoted or deactivated).
- A user on a temporary password can do nothing except change it.
- A deactivated user is signed out immediately; their refresh tokens are revoked.
- **Lockout** is per account **and IP address**: 5 wrong passwords from one IP lock only that IP for 15 minutes,
  so a stranger guessing a known employee ID cannot lock the real employee out. A separate, much higher
  account-wide ceiling (30 consecutive failures from any IPs) still stops a distributed guessing attack.
  A manager clears either with **Unlock** on the Staff page. See [AUTH.md](AUTH.md).
