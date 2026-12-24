# Pilot rehearsal (synthetic data only)

Run it on the real server, after sections 1 to 5 of the [hosting checklist](../hosting/CHECKLIST.md). You need the admin's laptop and two phones with mobile data.

The customers are made up and the places are public: nobody is called or visited. A desk is enough, except for step 11, which needs the delivery area.

**A step passes only if you see what the table says.** Write down every difference. Repair nothing during the run.

## Prepare
- [ ] Mac: make the file `rehearsal-orders.xlsx` (git-ignored). It has 8 customers; row 3 has no product and row 5 has no location.
```bash
cd services/api && .venv/bin/python -c "
import io, json, pathlib, openpyxl
from scripts.phone_setup import workbook
points = {p['id']: p for p in json.loads(pathlib.Path('../../tests/fixtures/public_locations_du_north.json').read_text())['locations']}
book = openpyxl.load_workbook(io.BytesIO(workbook(points)))
book.active['B3'] = None
book.active['D5'] = None
book.save('rehearsal-orders.xlsx')"
```
- [ ] Admin: in **Office & riders**, Office, Warehouse and two riders named `Test Rider A` and `Test Rider B` are set, as in section 4 of the hosting checklist.
- [ ] Every order of an older round is Completed or Not delivered: a phone starts with the oldest unfinished round.
- [ ] Both phones: the site is open in Chrome and the test rider is logged in.

## Run
| # | Do | You should see | OK |
|---|---|---|---|
| 1 | **Import.** Prepare → **Import orders** → the file | "8 rows found · 1 with errors · 1 to fix pin" | ☐ |
| 2 | **Import 7, skip 1** | Orders: "1 needs fixing". Skipped rows: "Row 3 Product is missing." | ☐ |
| 3 | **Fix pin.** **Fix 1 order** → `28.685844, 77.211671` → **Save pin** | "Pin confirmed". The Google Maps link opens St. Stephen's College | ☐ |
| 4 | **Fix row** → Phone Customer 2, Synthetic parcel 2, 0000000002, `https://www.google.com/maps?q=28.678721,77.209859` → **Add order** | Orders: "8 ready". Skipped rows is gone | ☐ |
| 5 | **Riders confirm.** **Round setup** → add both riders, capacity 4, start Office. On each phone: **Last stop** → **Confirm destination**. Then reload Prepare | Phones: "No route yet". Prepare: both riders "Ready" | ☐ |
| 6 | **Plan options**: **Equal** is chosen. Close it. **Make plan** | "Ready to issue" within 30 seconds; 4 customers per rider, with km and minutes. Phones still say "No route yet" | ☐ |
| 7 | **Issue routes** | Plan: "Issued". Within 1 minute, without a tap, each phone shows "Next stop · 1 of 4" and only its own customers | ☐ |
| 8 | **Complete.** Rider A: **Navigate**, back, **Call** without dialling, back, **Completed** → **Cancel**, then **Completed** → **Yes, delivered** | Google Maps opens at the right place. Cancel changes nothing. Then "Next stop · 2 of 4" | ☐ |
| 9 | **Postpone.** Rider A: **Customer unavailable** | "Postponed · will return", then the next customer. Live within 1 minute: "Test Rider A: 1 postponed" | ☐ |
| 10 | **Offline.** Rider A: airplane mode on, Wi-Fi off. **Completed** → **Yes, delivered**. Close Chrome, open the site again | "Completed · waiting to sync". After reopening: "Offline · saved route from …" and "1 queued". Live still counts 1 for Rider A | ☐ |
| | **Reconnect.** Airplane mode off. Keep the app open, tap nothing | Within 1 minute "1 update saved" and nothing "queued". Live: Test Rider A 2 / 4 | ☐ |
| 11 | **GPS**, outdoors in the delivery area. Rider A: **Recalculate my route** → **My current location** | "Route recalculated" | ☐ |
| 12 | **Return.** Rider A completes the last customer | "Return stop" with the customer of step 9 | ☐ |
| | Rider A: **Completed** → **Yes, delivered** | "Route complete", "4 / 4 delivered" | ☐ |
| 13 | **Not delivered.** Rider B: **Customer unavailable** on the first customer, then completes three | "Return stop" with the first customer | ☐ |
| | Admin: Prepare → that customer → Status **Not delivered** → **Save details** without a reason, then with "Nobody there" | Without a reason nothing is saved. Then "Saved.", and within 1 minute Rider B: "Route complete", "3 / 3 delivered" | ☐ |
| 14 | **Live** | 7 / 8, "1 not delivered", "Nothing stuck"; both riders "Route complete" | ☐ |
| 15 | **History**, then search `Test Rider B` | "7 / 8 completed · 1 not delivered", the reason under that customer, the right rider for each; the search leaves Rider B's four | ☐ |

## Two drills
Make a new round with `synthetic-orders.xlsx` from the hosting checklist (nothing to fix), up to step 7.
- [ ] **Site down:** server `docker compose stop app`. Both riders can still open their route and complete a stop. The admin names Rider B's next stop from the screenshot. Then `docker compose start app`: Live shows both stops.
- [ ] **A rider cannot continue:** follow the steps in the [stop rules](STOP-RULES.md#a-rider-cannot-continue). Rider B ends with all open customers. Before that, press **Plan options → Smart**, then **Re-plan**: every customer is still with the same rider.

## Result
| Date | Version | Phones, Chrome versions | Make plan, seconds | GPS: worked / tried | Differences |
|---|---|---|---|---|---|
| | | | | | |

Passed = every box ticked in one run. After a repair, start again at step 1.

*Tried on 24 December 2026 on the Mac, with the safeguards of PR #49: steps 1 to 15 in one run, and the second drill with three riders, the Smart re-plan included. Chromium, simulated phones and GPS position, real map tiles. The server was switched off instead of using airplane mode; Google Maps and the dialler were not opened. Not yet done: a real phone, the real server, the first drill.*
