# 30-day customer-data purge

Scope: customer details are deleted 30 days after a round is finished. One migration (`0010`: `delivery_rounds.purged_at`), no new dependency, no screen change. Not deployed, and **not scheduled yet**: nothing runs it by itself until the nightly job is set up with the deployment.

## Rule
A round is purged when **every order is Completed or Not delivered** (the second since PR #49; its reason is deleted with the customer details) and **nothing about its orders changed for 30 days** (30 × 24 hours, to the second). A late completion or an admin edit starts the 30 days again. A round with one Pending or Postponed order is never touched, however old it is.

| Deleted | Kept |
|---|---|
| Customer name (replaced by the order code), product, phone, instructions, link, map pin, same-building group | Order code, row number, status, completion time, who completed it |
| Excel file name (also inside the round's name), import summary, skipped-row list | Rider, assignment, route order, distances, plan versions, round date |
| Riders' Home and Custom points of that round | Which kind of destination the route used |
| Rows of uploads nobody saved, as soon as the preview has expired (1 hour); their file name after 30 days | |

## Delivery photos: 15 days (owner, 2027-01-02)
The same nightly command deletes every delivery photo, with its time and position, 15 days after the server received it, whatever the state of its round. A round that is purged loses its photos too. Encrypted backups keep them up to 14 days longer, like everything else. On the phone a photo exists only while its change waits to be sent.

## Safety
- **Not early**: no button, no API endpoint, no force option, and the 30 days cannot be changed from the command line. Running the command by hand deletes only what is due.
- **Unfinished rounds**: checked when listing, and again under the locks that every order edit takes. An order reopened at that moment saves its round.
- **Repeatable**: a second run changes nothing. Each round is one transaction, so a run that stops half way leaves whole rounds and is simply run again. Two runs at once are safe.
- **Logged**: `purged_at` on the round, and one line per round from the command: round id, date and number of orders, never a customer detail.
- **Nothing comes back**: a purged round refuses edits, pins, links, skipped rows and new rider destinations.

Command: `.venv/bin/python -m routewise_api.cli purge` (in `services/api`).

## Verification
- 13 new tests: one second before, exactly at and after 30 days; Pending and Postponed rounds 400 days old; repeat purge; stop half way; an order reopened during the purge; History counts, rows and search before and after; edits after the purge; no early purge.
- One test reads **every row of every table** after the purge and looks for the customer's details, so a forgotten copy fails it.
- Seven deliberate defects (for example no second check, no unfinished check, one second early) were each caught.
- Full backend suite: 547 passed, 3 skipped (opt-in live tests).
- Browser tests were not run: no web code changed.

## Deviations and limits
1. **The 30 days start at the round's last order change**, not at the import. The request said "after 30 days"; this keeps details while a round is still being corrected.
2. **An unfinished round keeps its customer details for ever**, as asked ("never touch"). One forgotten Postponed order is enough. Every run lists such rounds as `KEPT`; an admin must finish them.
3. **Product text is deleted too.** It is not on the "keep" list and can contain personal text.
4. **Riders' Home and Custom points are deleted too.** They are not customer data, but not on the "keep" list either.
5. **History shows the order code where the customer name was.** Search by customer name no longer finds such a round; order code, rider and date do.
6. **A purged round disappears from the rider's list.** It is finished and has nothing left to show.
7. **Backups are not purged.** A backup keeps the details until it is itself deleted, so the backup period must be decided with the deployment. After restoring an old backup, run the purge again.
8. The purge trusts the server's clock.

## Owner decisions (2026-12-24)
- Unfinished rounds keep their customer details until an admin finishes or clears them.
- Backups: encrypted, kept 14 days, then deleted. Customer details can therefore live up to 14 days longer in a backup.
- The nightly job is set up during hosting.
