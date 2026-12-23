# Step 2B report: status changes without a connection

Scope: Completed, Customer unavailable (and Postpone, Return to Pending) work without a connection. They wait on the phone and are sent when the server can be reached. One migration (`0009`), no new dependency.

## What changed
- **Every tap is written to the phone first**, then sent. It leaves the phone only when the server has answered it. Reload, reopen or a crash in between loses nothing.
- **Sending**: when the app opens, when the connection or the app comes back, on Sync now, and every 15 seconds while something waits and the app is open. One at a time, in the order of the taps, from one tab at a time.
- **No duplicates**: each change has its own id. The server stores the ids it has accepted (`status_operations`) together with the change. The same change sent again gets its first answer and is not applied again, also when the first answer was lost, the admin edited the order since, or it moved to another rider.
- **The server wins**: if the order changed meanwhile, the rider sees "Not saved: Completed", the customer and the status now. Retry sends it again based on that status. A Completed order offers only Dismiss. The message stays until the rider answers it, also after a reload.
- **Shared phone**: unsent changes stay after a log-out or an expired login and are sent when the same rider logs in again. Another rider neither sees nor sends them.
- **Recalculate my route** waits until everything is sent, so it never uses old statuses.

## Wording
| Where | Text |
|---|---|
| Header | "Offline · saved route from 09:30 · 1 queued", "Syncing · 1 queued", "Online" |
| After a tap | "Completed · waiting to sync", or as before when saved at once |
| Full route | "Waiting to sync" under the customer |
| After sending | "3 updates saved" |
| Refused | "Not saved: Completed" and "Asha Rao · now Pending" |
| Log out with unsent changes | "1 update not sent", Sync now, Log out, Close |

## What is on the phone
Order code and status, as approved, plus what the server needs to apply them safely: the rider's username, the order's internal id, the change id and the order version. No name, product, phone number, note or location of a customer.

## Deviations and limits
1. **Log-out keeps unsent changes instead of offering to delete them.** The plan of 23 December listed "Delete them". Your shared-phone rule and "no lost updates" say they are kept, so nothing is ever deleted unsent.
2. The header says "queued" as in the approved reference; the rows and messages say "waiting to sync".
3. "Could not confirm the save" with Retry (M6) is gone: such a change is now queued.
4. **History shows the time a delivery reached the server**, not the time of the tap. After hours offline these differ. The approved rule is that server time decides.
5. Changes are sent only while the app is open.
6. A strict conflict rule: any admin edit of the order, even of its note, makes an offline change "Not saved". Retry is one tap.
7. Clearing the browser's data deletes unsent changes. If the phone cannot store a change, the tap is refused with "Not saved on this phone. Try again."
8. Unsent changes of a rider who never logs in on that phone again stay there (order code and status).
9. If the saved route has expired (18 hours), it is no longer shown, but the unsent changes stay and are sent after the next log-in.
10. On the plain-HTTP Wi-Fi test address the queue lasts only while the page is open. The real app runs on HTTPS.

## Verification
- **Backend**: full suite, 534 passed, 3 skipped (the opt-in live-tile tests). New: a change sent again after an admin edit and after a reassignment, the same change twice at once, a reused id, a refused change on a Completed order.
- **Frontend**: 211 unit tests, typecheck, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- **Offline, built app at 390 px** (`fastapi-offline-queue.spec.ts`, 5 tests): a whole route delivered with the server really stopped, with reload, close and reopen, then sent without a tap and each change applied once; two tabs reconnecting at the same moment; conflict, reload and Retry; shared phone; expired login. The saved-route, offline-shell and geolocation specs: 15 tests.
- **Browser, desktop and mobile**: 150 tests. Three older tests that expected "Could not confirm the save" were changed to the queue, including the lost-answer case.
- **Do the tests catch mistakes?** Each of these was removed on purpose in turn, and a test failed: the one-tab-at-a-time lock, the stored queue, the server's check for the same change arriving twice at once.
- `screenshots/`: four states, and `compare-offline-queued.png` beside the approved reference.

## Before the next phone test
The phone database needs migration `0009`: `services/api/.venv/bin/python services/api/scripts/phone_db.py upgrade` (keeps the data).

## Not verified
- No real phone; airplane mode is checked on HTTPS in step 3. No screen reader. Chromium only.
- A full phone storage was not simulated.
