# Demo script: flight SA849 (about 8 minutes)

Use two browsers (or one normal + one private window) so you can show **live** updates between roles.
Accounts are in the README. Before the demo, make sure `SA849` exists for today (`npm run seed` is safe to repeat
on a development database).

| # | Who | Do this | What the audience sees |
|---|---|---|---|
| 1 | Manager `EMP001` (window A) | Sign in. | Dashboard: flights today, active flights, pending operations, **delay-risk** card. |
| 2 | Manager | **Flights → Create flight room**: `SA850`, today, departure 30 min from now. | The new card appears on the dashboard **red** ("Delay risk"): 0 of 8 done, departure inside the hour. |
| 3 | Manager | **Allocation** → pick `SA849` → tick Arun and Bala → **Assign selected**. | Assignment saved. |
| 4 | Staff Arun `EMP101` (window B) | Sign in, **My flights → Open room** on `SA849`. | Bell shows "assigned" notification. Room opens with the 8-item checklist and chat. |
| 5 | Arun | Tick **Passenger disembarking**. | Turns green "Completed by Arun · time". In window A the manager's card moves forward **without refresh**. |
| 6 | Arun | Send text: `Bags unloading started @Bala`. Pick Bala from the @ list. | Bala is highlighted and gets a bell notification. |
| 7 | Arun | Record a **voice note** (mic → speak → Send). Send a **photo**. | Appears for the manager immediately; plays through a signed link. |
| 8 | Arun | Browser dev tools → **Network → Offline**. Send `Fuel truck arrived`. | Message shows **"Offline – will send when you have signal"** and a banner. Turn the network back **online**: it sends itself, once. |
| 9 | Manager | Open `SA849`, **Undo** an item, give a reason. | Item turns grey again; the reason is in the audit log. |
| 10 | Manager | **Staff** page: have someone type 5 wrong passwords for Bala's ID, then show **Unlock**. | Only that IP is locked; the real user still signs in. **Unlock** clears it. |
| 11 | Manager | Tick the remaining items as Arun/Bala, then **Archive room**. | Arun's screen switches to "no longer have access" at once; the room leaves My flights. |
| 12 | Manager / Supervisor | **Archives → View** `SA849`. | Read-only history: chat, checklist record with names and times, the correction and its reason. No message box. |

## Security points worth saying out loud

- A staff member not assigned to a room gets the **same 404** as for a room that does not exist.
- Passwords are bcrypt-hashed; sessions are httpOnly cookies with rotating refresh tokens.
- Media is private: every voice note and photo goes through an access check, then a short-lived signed URL.
- Everything important is in the **audit log**: logins, lockouts, unlocks, password resets, checklist corrections.

## Before a live demo

- Change the seeded passwords: `npm run seed:lock` forces every demo account to choose a new password at next sign-in.
- Check `https://<your-app>/api/health` returns OK and the header shows the green **Live** pill.
