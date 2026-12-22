# M5 report: Prepare part 2 (import, plan, issue)

Scope: import sheet, partial import with a fix queue, real planning-run states, Issue routes, far-pin confirmation. One migration (0007). No dependency change, no prototype code or synthetic data in the build.

## What changed
**Import**
- "Import orders" on Prepare opens the approved sheet: file name, rows found, customer list, `Import N`. The old Import page and its route are gone.
- All-or-nothing stays the default. With invalid rows the sheet lists them first (`Row 8: Product is missing.`) and the button reads `Import 7, skip 1`; pressing it is the admin's choice and sends `partial: true`. Without that flag the server still refuses. File-level errors can never be skipped.
- Skipped rows go to a "Skipped rows" list on Prepare with row number and reasons only. No value of a skipped row is stored. "Fix row" opens a drawer where the admin enters the row again; it becomes an order of the same round, once.
- A location link that resolves inside the area imports Ready. A missing location no longer blocks its row: the order imports with Fix pin, like a broken or out-of-area link.

**Plan**
- "Make plan" starts the run from the header. Running, failed, stale (`Round changed during planning`), interrupted and success come from the server's run record. A run is followed again after a reload.
- A Pending order's pin more than 200 m from the nearest road for the round's vehicles stops planning with a list (customer, distance, Fix pin) and "Plan anyway". The confirmation covers exactly the pins and order versions shown.

**Issue routes**
- `delivery_rounds.issued_at` (migration 0007). Rounds that already have a plan are backfilled with their first plan's time; others stay unissued.
- Until issue, riders get no order, count, route or reroute for the round, from any rider endpoint. Their own round setup stays visible, because planning needs their confirmation.
- Only the current, up-to-date plan the admin was shown can be issued first. Later plans are live as soon as they are saved.

**Found and fixed while testing**: grouping two same-building orders right after editing one was refused as out of date, because the panel still held the old order version.

## Deviations
1. The import sheet shows the product where the reference shows an area: orders have no area data.
2. Before the first import there are no summary cards or rider rail (as in M4): riders belong to a round, and there is none yet.
3. Round selector, tools row and the Orders table below the route cards remain from M4. "Import orders" was added to the tools row for a second import.
4. The Skipped rows list, Fix row drawer, problem card and far-pin sheet have no reference image; they use the approved card, drawer and sheet.
5. A location that resolves inside the area but belongs to another row cannot be detected (two customers may share a building). The admin corrects it from the order's drawer.
6. The far-pin question is asked again on every re-plan while the pin stays far. It covers order pins, not Office, Warehouse, Home or Custom points.
7. The server's own messages are shown as they are; some still say "optimize again".
8. "Earlier screens" (Round setup, Plan, Office & riders) stay until M8.

## Verification
- **Backend**: full suite 508 passed, 3 skipped; the 3 are the opt-in live-tile tests, run separately: 3 passed. New `tests/test_prepare_m5.py`: partial import, no customer values in the skipped report, two simultaneous commits create one round, issue visibility and re-plan, issue refusals and repeat, far-pin confirmation. New backfill test in `tests/test_migrations_privacy.py`.
- **Frontend**: typecheck, 185 unit tests, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- **Browser**: every spec at desktop and mobile. The first full run had two failing specs: `phase2` (it assumed Prepare never follows a planning run; the spec was updated) and `phase4c` (the bug above; fixed in the page). Both files, `phase1` and `phase2-live` then passed on the final code. The other specs passed on the code just before that fix and were not repeated.
- **Screenshots**: `screenshots/compare/` has empty, import, plan ready and issued at 1280 and 390 beside the approved references; `screenshots/raw/` has all 12 states. Import, planning (real local Valhalla tiles), the stale run and issue went through the page itself; customers are synthetic, and the failed run was inserted in the database (`seed_m5.py`). No horizontal overflow, no console errors.

## Not verified
- No real phone and no screen reader.
- `scripts/phone_setup.py` now issues its round, but was only compiled, not run: it rebuilds the owner's phone database.
- An interrupted run on this page is covered by a unit test only, not by a browser run.

## Before the next phone test
The phone database needs migration 0007. `scripts/phone-server.sh` refuses to start until the owner runs `services/api/.venv/bin/python services/api/scripts/phone_db.py upgrade` (keeps the data).
