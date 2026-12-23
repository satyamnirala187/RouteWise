# Step 2A report: the rider's saved route

Scope: a rider who has opened their route online once can reload or reopen the app without a connection and still read it. Read-only: no status change is queued (that is step 2B). No migration and no new dependency.

## What changed
- **Saved on the phone**: whenever the server confirms the rider's view, the app also saves `GET /api/rider/snapshot`: the rider's own part of the newest 3 issued rounds in which they still have an open order. One record in IndexedDB, together with the time.
- **Offline start**: if the server cannot be reached, the saved route opens in the approved rider screen with "Offline · saved route from 09:30" (with the day when it is not from today). Navigate, Call and Full route work as links. Completed, Customer unavailable and Postpone stay in place, disabled.
- **Back online**: the app looks again when the connection returns, when it comes back to the foreground, and on Refresh. The saved route stays on screen until the server answers.
- **Deleted** on log-out, on any log-in on that phone, when the account is deactivated, when no open order is left, and 18 hours after the save. A lost connection or an ended session alone does not delete it.
- **Log-out without a connection**: the route is deleted at once. The login cookie can be ended only by the server, so the next online start finishes the log-out before anything else. Without this the phone would have signed the rider back in.
- **Server**: a deactivated account now answers `account_disabled`. Before, its ended session looked like any expired one, so the phone could not know it had to delete the route.

## What is on the phone
Rider name and username, and per round: order code, customer name, product, contact, instructions, order pin, status, stop order, and the plan summary. Not saved: other riders' orders, admin data, Home or Custom coordinates, reroute options, password, login cookie, security token. The service worker still never touches `/api/`.

## Deviations and limits
1. The saved wording follows the approved reference without "1 queued", because nothing is queued yet.
2. There is one saved route per phone, not one per user, because any log-in deletes the previous one. The same rider logging in again gets it back from the server at once.
3. If the connection is lost while the live page is open, that page behaves as in M6: a status tap says it could not be confirmed and offers Retry. Only a page started without a connection has the buttons disabled. 2B replaces both.
4. If the app is never opened again, the browser keeps the record after 18 hours; it is deleted, not shown, at the next open. The route is readable on an unlocked phone during those 18 hours.
5. A finished route is not kept: after the last delivery an offline start shows the connect screen.
6. When the phone reports a network but the server does not answer, the saved route appears after at most 10 seconds.
7. A deactivated rider's phone deletes the route when it next reaches the server. Without a connection the 18-hour limit applies.
8. The browser can clear its storage itself when the phone is full.
9. The saved round list shows names only, without the "n to deliver" count.

## Verification
- **Unit**: 202 web tests, typecheck, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- **Airplane-mode style** (`fastapi-offline-route.spec.ts`, 5 tests, built app, 390 px): the server is really stopped, so the page and the service worker both get a refused connection. Reload, close and reopen, Refresh, and return online; once more with the browser's own offline mode. Exact content of the phone's storage. Each deletion: log-out, another rider, an admin, deactivation, offline log-out, 18 hours.
- **Offline shell and geolocation** on the built app: 10 tests. One start-up test now uses an admin, because a rider sees the saved route there.
- **Browser, desktop and mobile**: 150 tests. In the first full run 2 tests failed at both sizes: they expected empty browser storage after an ended session, where the approved rule keeps the route. The shared check was corrected and those files passed again. The header wording was changed after that run; the offline specs were run again after it, the unaffected files were not.
- **Backend**: 65 tests of the areas touched (rider deliveries, accounts, deactivation, permissions, sign-in). CI runs the full suite.
- `screenshots/`: next stop and full route offline, and `compare-offline.png` beside the approved reference.

## Not verified
- No real phone. USB cannot prove airplane mode; the real check follows on HTTPS (step 3 of the approved plan).
- No screen reader. Chromium only.
