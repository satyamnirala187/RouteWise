# M3 report: Live (production)

Scope: the Live endpoint and page on real data. Admin-only, read-only. No schema change, no dependency change, no prototype code or synthetic data in the build.

## What changed
- `routers/admin_live.py`: `GET /api/admin/rounds/{round_id}/live` returns `generated_at`, `round {id, label}`, `totals {orders, completed, pending}`, `riders [{id, name, done, total, state}]` (`state`: idle / delivering / complete) and `attention [{code, rider, count}]`. Unknown round: 404.
- Attention codes (the approved four): `postponed` (per rider, with the count; also orders nobody holds), `stale_route` (the current plan's `route_version` no longer matches the round's: the existing `plan_validity` rule, so a rider's own delivery progress never triggers it), `endpoint_outdated` (a participating rider's confirmation is older than their setup), `run_failed` (the newest round planning run is failed or interrupted; a later success clears it).
- `GET /api/admin/rounds` also returns `label` (the same IST round label as History) so the selector shows "Today · Evening" instead of the import name.
- `pages/LivePage.tsx` on `/admin/live`: the approved layout (three stats, progress bar, Riders, Needs attention).
  - Round selector only when there is more than one round; defaults to the newest; kept in the URL (`?round=`) like the other admin pages.
  - Polls every 30 s while the tab is visible; nothing is fetched while it is hidden, and the page refreshes as soon as it is visible again.
  - A failed refresh keeps the last good numbers in memory only (nothing stored) and shows the amber "Offline · showing HH:MM" with the time of those numbers; the next good refresh clears it. A first load that fails shows a short error with "Try again". A 401 returns to sign-in.
- Old placeholder removed from `App.tsx`; the shell test that asserted the Live placeholder now only checks the "Earlier screens" links.

## Privacy
The response has exactly those fields: no device position (none is stored anywhere), no customer name, contact, location, link or instructions, no rider destination or coordinates, no usernames. A test asserts the exact key sets and that none of the seeded private values or field names appear in the raw response.

## Deviations
1. Eyebrow is "Today's round" for today's rounds and the round label for others (the reference is single-round and today).
2. "Updated 21:00" shows the server time of the numbers (IST), not "just now".
3. Attention wording is new, as the references only show "Rohan delivering" and "Nothing stuck": "Saved routes are out of date", "Last planning run failed" (red), "<Rider> end point is outdated", "<Rider>: N postponed".
4. The Attention stat counts attention lines, not postponed orders.
5. A rider with orders but none completed shows "Waiting" (as in the prototype); a rider with no orders shows "No orders".
6. Failed run and outdated end point are shown for the round selected, not only the latest; "Soon" copy for Live is gone, so Live no longer has a placeholder.

## Verification
- Backend: `tests/test_live.py` (9): admin-only (401 anonymous, 403 rider, 404 unknown round), counts and riders on a planned round, progress by the rider's own status change updates counts and is not a stale route, postponed is attention for its rider, a changed pin makes the route stale, a rider's changed end point is outdated, the latest failed/interrupted run is attention and a later success clears it, an empty round, and no private-field leakage. The generic permission tests cover the route (anonymous 401, rider 403, CSRF). **Full backend suite: 498 passed, 3 skipped (opt-in live tiles).**
- Frontend: typecheck; **169 unit tests** (4 new: counts, riders, attention and switching rounds; the mocked failed refresh keeps the last numbers with the offline label and recovers; timer refresh while visible and pause while hidden; first-load failure and 401); production build; `check:dist`; `npm audit` 0.
- e2e: `live.spec.ts` (new: Live opens from the nav, shows the stats and cards, a dropped network shows "Offline · showing" with the same numbers and recovers), plus `history.spec.ts` and `phase1.spec.ts`: 12/12 on desktop and mobile. The offline-shell and phase 2 specs were not re-run (no shell, service-worker or shared-page change).
- Screenshots on seeded synthetic data (`seed_live.py`): `screenshots/compare/live-in-progress-1280.png` and `live-complete-1280.png` beside reference images 13 and 14; `live-in-progress-390.png`, `live-complete-390.png`, `live-offline-390.png` beside the approved prototype; raw frames for the attention state (failed run, outdated end point, postponed, with the round selector) and offline at both widths. Checks: no overflow, no targets under 44 px, no console errors; the numbers match the references (4 / 6, Asha 3/3, Rohan 1/3; 6 / 6 "Nothing stuck").

## Not verified
No real phone, no screen reader. `stale_route` is covered by the pytest pin-change case, not in a screenshot. Polling load with many admins is not measured (one small query set per refresh).
