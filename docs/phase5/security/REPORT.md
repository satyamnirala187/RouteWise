# Security recheck before hosting

Scope: sign-in, permissions, CSRF, sessions, rate limits, errors, headers, logs and the repository. Six real problems were found and fixed, each with a test that fails without the fix. No migration, no new dependency, no screen change. Not deployed.

## Fixed
| # | Problem | Now |
|---|---|---|
| 1 | **Customer names in the server log.** The access log writes the whole address, and History search puts its text there: `GET /api/admin/history?q=Ananya%20Sharma` | The log stops at the `?` |
| 2 | **The limit of 5 wrong passwords could be passed.** Of 30 guesses sent at the same moment, 18 were checked. Each check also needs 64 MB, so a burst could exhaust a small server | One password check at a time per server: exactly 5, then "try again later" |
| 3 | **A typo switched the production protection off.** `ROUTEWISE_ENV=prod` ran as development: cookies without Secure, API docs open | Only `development` or `production` is accepted; anything else refuses to start |
| 4 | **Production accepted unsafe site addresses** (http, or the localhost defaults) | It starts only with `https://` addresses. A blank setting means the safe default |
| 5 | **Odd characters crashed a request**: a NUL character in a username, order or address, or a username that grows when lower-cased | A normal refusal (401, 404 or 422) |
| 6 | **Error 500 went out without security headers**, and its log entry could hold a customer's whole row, because PostgreSQL quotes the row in its message | "Something went wrong" with all headers; the log says where and which kind of error, never the message |

Also corrected: the migrations switched the app's loggers off inside the test process, so the older "no customer data in the log" tests heard only part of the log. They now hear all of it, and pass.

## Checked, no problem found
- **Permissions**: every endpoint without a login is 401, every admin endpoint is 403 for a rider and the other way round. The list comes from the app itself, so a new endpoint is included.
- **A rider sees only their own route**: new test with a rider outside the round who calls **every** rider endpoint with another rider's real round, order and recalculation ids: always 404, no name, nothing changed.
- **CSRF**: every change needs the session's own token and our own site as the origin; sign-in checks the origin.
- **Passwords**: Argon2id, 12 characters or more, never stored, returned or logged. A wrong name and a wrong password get the same answer.
- **Sessions**: only a keyed hash is stored; they end after 12 hours without use, after 7 days, on log-out, on a new password and on deactivation, at once.
- **Headers**: Content-Security-Policy, no framing, nosniff, no-store for data, HSTS and the `__Host-` cookie in production.
- **Repository**: gitleaks over all 66 commits: one known false positive (a web path). All 405 screenshots were read with text recognition: synthetic data only. No tracked spreadsheet, database copy or `.env`. GitHub: 0 open code, secret and dependency alerts. `npm audit` and `pip-audit` for the app: 0.

## Verification
- Backend: 563 passed, 3 skipped (opt-in live tests); 16 new. Nine deliberate defects were each caught.
- Browser: 158 passed on desktop and mobile, and 20 on the built app (offline queue, saved route, offline shell, location). The first run of those 20 had 4 failures while leftover load from an earlier stress test kept the machine far too busy (load 65 on 8 cores): one test hit its 30-second limit, two failed because of it, and in one the tap on Update had no effect within 15 seconds. With the load gone all 20 pass, and the Update test passed 11 of 11.
- A real server was started and its log read before and after fixes 1 and 5.

## Needed when hosting (cannot be fixed in the code)
1. `ROUTEWISE_ENV=production`, the https address in `ROUTEWISE_ALLOWED_ORIGINS`, and a new secret key and database passwords, never the ones from this Mac.
2. **Tell the app which proxy to trust** (`FORWARDED_ALLOW_IPS` = the proxy's address only) and do not publish the app's own port. Otherwise all visitors look like one address, and 20 wrong passwords by a stranger lock everybody out.
3. Redirect http to https. Keep the proxy's own access log off, or without the part after `?`.
4. PostgreSQL: `log_error_verbosity = terse`, `log_statement = none`, `log_min_error_statement = panic`; the app's database user must not be a superuser; no public port.
5. Nightly purge, and encrypted backups deleted after 14 days (owner's decisions of 2026-12-24).

## Limits, left as they are
1. **Somebody who knows a username can keep it locked** with 5 wrong passwords every 15 minutes. People already signed in are not affected, and Set password unlocks a rider at once. Without this lock, slow guessing would be easier.
2. Passwords are checked for length only, not against a list of common ones.
3. **Merge commits on GitHub carry the owner's personal email** (25 since 19 October, in a public repository). Removing them needs a history rewrite. From now on merges are made with the noreply address; GitHub's setting "Keep my email addresses private" does the same for merges on the website.
4. Some synthetic phone numbers in tests and screenshots look like real Indian mobile numbers. They were made up and are not known to belong to anyone.
5. The Phase 0 routing spike pins `opentelemetry-api` 1.45.1, which has a known vulnerability (fixed in 1.45.2). The spike is never deployed; the app already has 1.45.2.
6. The Update tap that once had no effect (see Verification) is not explained. The bar stays, so the rider can tap again or reopen the app. It is not related to this change.
7. This is a review by the same assistant that wrote the code, not an outside penetration test.
