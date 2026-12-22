# M2 report: History (production)

Scope: History endpoints and page on real data. Admin-only, read-only. No schema change, no dependency change, no prototype code or synthetic data in the build.

## What changed
- `routewise_api/history.py` (pure helpers: round label, search matching, LIKE escaping, IST clock time) and `routers/admin_history.py`:
  - `GET /api/admin/history?q=` returns the last 15 rounds, newest first: `id, label, orders, completed`.
  - `GET /api/admin/history/{round_id}/deliveries?q=` returns `{round, truncated, rows[{id, time, customer, rider, status}]}`. A round outside the last 15 is a 404.
- Labels (IST, from the round's `created_at`): `Today | Yesterday | 20 Dec (| 20 Dec 2025) · Morning (before 12:00) | Afternoon (12:00-15:59) | Evening (from 16:00)`.
- Search: customer name, rider name, round label or date (`20 Dec`, `20 Dec 2026`, `2026-12-20`, `today`, `evening`). A search that names the round keeps all its rows; otherwise only the matching customer/rider rows are shown. Case-insensitive, whitespace-normalised.
- Bounds: search text at most 100 characters and no NUL (422 otherwise, never truncated); parameterised, with `%`, `_` and `\` escaped; at most 500 rows per round, with `truncated` reported (the page says "Showing the first N of M.").
- Times: `completed_at` in IST as HH:MM; NULL stays null and the page shows "—". A missing rider shows "—".
- `pages/HistoryPage.tsx` (approved layout, copied from the prototype's structure, on real data), route `/admin/history`, types in `api.ts`.

## Privacy
Only time, customer name, rider name and status leave the server. No contact number, location, coordinates, link or instructions. Pinned by a test that asserts the exact key sets and the absence of seeded contact, link, note and coordinate values in the raw response. Nothing is deleted; retention stays a separate owner decision (D6).

## Deviations
1. The Rounds list scrolls inside its card (up to 15 entries); the reference shows four. At 1280 the fifth is partly visible at the card edge.
2. Rows of a round that is not fully completed show a status dot for the real status (Postponed amber, Pending blue) and "—" for the time. The reference only has Completed rows.
3. New short copy not in the references: "Loading…", the error line with "Try again", "No rounds yet.", "No rounds match.", "No deliveries match.", "Showing the first N of M.".
4. Search is substring matching, not fuzzy; date forms other than those listed (for example `20/12`) do not match.
5. The M1 shell items are unchanged (temporary "Earlier screens" row, sidebar footer).

## Verification
- Backend: `tests/test_history.py` (8): label boundaries in IST, admin-only (401 anonymous, 403 rider), last 15 and newest first and older rounds 404, counts and rows and ordering, no contact/location leakage, search by customer/rider/date/label, escaping and bounds (`%`, `_`, `\`, SQL-looking text, 101 characters, NUL), row cap. A deliberate break of the escaping made the escape test fail. The generic permission tests (anonymous 401, rider 403, CSRF) cover the new routes. **Full backend suite: 489 passed, 3 skipped (live-tile tests, opt-in).**
- Frontend: typecheck; **165 unit tests** (5 new for the page: rows and dashes, selecting a round, search with URL-encoding, error and retry, 401 handover); production build; `check:dist`; `npm audit` 0.
- e2e: `history.spec.ts` (new) + `phase5a1-dev.spec.ts` pass on desktop and mobile; `phase1.spec.ts` 10/10 together with the first run. The offline-shell and phase 2 specs were not re-run (no shell, service-worker or shared-page change in M2).
- Screenshots on seeded synthetic data (17 rounds, so the 15 limit shows): `screenshots/compare/history-1280.png` (reference image 15 beside production), `history-390.png` (approved prototype beside production), plus raw frames for a second round, a search ("rohan") and no match at both widths. Browser checks: no overflow, no targets under 44px, no console errors, 15 rounds listed from 17, the search "rohan" leaves only Rohan rows, Chrome's accessibility tree keeps the table at 390 (1 table, 7 rows, 24 cells, 4 column headers).

## Not verified
No real phone, no screen reader. Search behaviour on very large rounds beyond the 500-row cap is only unit-tested with a lowered cap. Retention (older than 30 days) is not implemented, by decision.
