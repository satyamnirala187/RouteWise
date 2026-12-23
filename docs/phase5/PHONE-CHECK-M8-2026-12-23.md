# Android phone check of the production UI (M8), 23 December 2026

**Results are owner-reported**, one step at a time, on a real phone. Rows marked *(also in the database)* were confirmed by reading the phone test database after the step, without changing it. This is not production acceptance.

| | |
|---|---|
| Build | `3cb6dd7` (M8 merged), built and served by `scripts/phone-server.sh localhost` |
| Phone | Android phone, model code CPH2707, Chrome. Android and Chrome versions not collected |
| Connection | USB, `adb reverse`, `http://localhost:8020` |
| Data | Synthetic only, database `routewise_phone` (upgraded from `0006` to `0008`, data kept) |

## Results

| # | Check | Result |
|---|---|---|
| 1 | Admin logs in; Prepare fits the screen | Pass |
| 2 | Excel import on the phone: 7 rows, one without a product: "Import 6, skip 1" | Pass *(also in the database)* |
| 3 | Fix the skipped row; set two missing pins by coordinates | Pass *(also in the database)* |
| 4 | Two customers with the same pin grouped as one stop | Pass *(also in the database)* |
| 5 | Two riders added; Rider A confirmed on the phone, Rider B in Chrome on the Mac | Pass *(also in the database)* |
| 6 | Make plan on real local roads. Rider A still sees nothing before Issue | Pass |
| 7 | Issue routes; Rider A's route appears | Pass *(also in the database)* |
| 8 | Navigate opens Google Maps; Call opens the dialler (no call made) | Pass |
| 9 | Completed (with Cancel first); Customer unavailable postpones and moves on | Pass *(also in the database)* |
| 10 | Recalculate from the last completed stop; the other rider's route unchanged | Pass *(also in the database)* |
| 11 | Real phone location about 500 km from Delhi is refused; the route is unchanged | Pass *(also in the database)* |
| 12 | Live shows the right numbers and refreshes by itself | Pass |
| 13 | Return stop for the postponed customer; Route complete, 4 / 4 | Pass *(also in the database)* |
| 14 | History and its search | Pass |
| 15 | Covered buttons, unreadable text, confusing screens | None reported |

No defect was found and no app code was changed.

## Not tested, still open

- **A successful recalculation from real GPS inside the delivery area** on this build. The owner was 500 km away. It last passed in October 2026 ([results](../phase4/PHONE-TEST-RESULTS.md)). Repeat it in Delhi before the pilot.
- Offline and airplane mode: not built yet, and USB cannot prove it. HTTPS: not deployed yet.
- Rider accounts (add, set password, deactivate) on the phone.
- Other phones, other browsers, a screen reader.

Rider B's destination was saved as Warehouse although the step said Last stop. The owner did not say which was tapped. The browser test that saves Last stop passes.
