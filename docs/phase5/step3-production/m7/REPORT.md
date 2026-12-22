# M7 report: rider accounts in the admin portal

Scope (D7): an admin can create a rider, set a new password, deactivate a rider and reactivate them, in **Prepare → Office & riders**. One migration (`0008`), no new dependency, no prototype code or synthetic data in the build.

## What changed
- **Add rider**: name, default vehicle, username, password. The admin types the password and gives it to the rider; "Show password" lets them check it first.
- **Edit** on a rider's row opens name and vehicle, **Set password** and **Deactivate**. Deactivate asks once more.
- **Setting a password** ends every session of that rider. It also clears the 15-minute lock after too many wrong passwords, so the new password works at once.
- **Deactivating** signs the rider out, blocks sign-in and marks the plans of every round they are in as out of date. The page says how many rounds need a new plan. It uses the same locked operation the command line already had.
- **Reactivating** lets the rider sign in again with the same username and password. Old sessions stay ended, and plans marked out of date stay so until the admin plans again. Added after the first review.
- **Last active admin**: cannot be deactivated, also when two admins are deactivated at the same moment. The portal only accepts rider ids, so it cannot reach an admin account at all; the command line refuses with a message.
- **Audit log**: new table `account_events` (time, who, action, account). The row is saved together with the change, for the portal and the command line ("who" is empty for the command line).
- **Passwords**: stored only as an Argon2id hash; never in an answer, a log or the audit table. Database errors no longer print their parameters, which could have contained a hash or customer data.
- Office and Warehouse on the same page moved to the approved style; their behaviour is the same.

## API
| Route | Result |
|---|---|
| `POST /api/admin/riders` | 201 with the profile; 409 if the username is taken; 422 for invalid fields |
| `PUT /api/admin/riders/{id}/password` | `{"ok": true}` |
| `POST /api/admin/riders/{id}/deactivate` | the profile and `rounds_invalidated`; repeating it changes nothing |
| `POST /api/admin/riders/{id}/reactivate` | the profile; repeating it changes nothing |

All four need an admin session, the session's CSRF token and an allowed origin. Password: 12 to 256 characters. Username: 3 to 64 letters, numbers, dots, dashes or underscores, stored in lower case.

## Deviations and limits
1. None of the 16 approved references shows rider accounts. The page follows the approved drawer, card, status and button styles, so there is no side-by-side comparison.
2. The command line can deactivate but not reactivate an account; reactivating is in the portal, for riders only.
3. The audit log has no screen; it is read in the database.
4. A deactivated rider keeps their Postponed and Completed orders, as before.
5. Admin accounts are still managed only on the command line.

## Before using it
Existing databases need the migration. Development: `cd services/api && .venv/bin/alembic upgrade head`. The phone database (owner only): `services/api/.venv/bin/python services/api/scripts/phone_db.py upgrade`, which keeps its data. Without it, account changes fail.

## Verification
- Backend: all 28 test files, 527 passed, 3 opt-in live-tile tests skipped, before Reactivate was added. After it, the 7 affected files passed (137 tests); CI runs all of them. New `test_rider_accounts.py` covers access, CSRF and origin, password handling, sessions, last admin and audit log. Three protections were removed one at a time in a separate copy (sign-in lock, admin lock, session revocation); a test failed each time.
- Frontend: typecheck, 195 unit tests, build, `check:dist`, `npm audit` 0 vulnerabilities.
- Browser, desktop and mobile, all passing: the new `rider-accounts.spec.ts`, phases 1 to 4, history, live, rider screen, dev shell, and FastAPI geolocation and offline shell.
- `screenshots/`: 8 states at 1280 and 390. No horizontal overflow, no target under 44 px, no console errors.

## Not verified
No real phone and no screen reader. The two real-Valhalla browser specs were not run, because routing did not change.
