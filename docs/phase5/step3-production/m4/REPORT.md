# M4 report: Prepare part 1 (production)

Scope: Orders, Riders and Plan on one page, on real data. No backend change, no schema change, no dependency change, no prototype code or synthetic data in the build.

## What changed
- `pages/PreparePage.tsx` is `/admin/prepare` (the old Orders page is gone; its two panels moved to `components/OrderTools.tsx`).
  - Header: round label, "Prepare the round.", `N orders · N riders · Plan not made | ready | out of date`, one primary action: Import orders (no orders), Fix N orders (opens the first Fix pin drawer), Make plan / Re-plan (opens the Plan drawer). A round selector appears only with more than one round.
  - Three summary cards (Orders `N ready | N needs fixing`, Riders `N ready | N not ready`, Plan `Waiting | Ready | Out of date`).
  - Orders table: order code, customer, product, status (Ready, Fix pin, or the order's Postponed/Completed). The Fix pin status opens the Fix pin drawer; the customer opens the order drawer. The table scrolls inside its card (560 px on a desktop, 70% of the screen on a phone), so 100+ orders do not lengthen the page.
  - With a current plan, route cards sit above the table: rider, planned distance and time (`4.2 km · ≈ 38 min`), numbered stops (customer and product; a stop opens its order), and a state (Route ready, Out of date, Awaiting recalculation).
  - Right rail: Riders (participating riders only: destination, confirmation, Ready / Not ready) and Plan (assigned n / total, state).
- Drawers (approved right-hand drawer, native dialog, Esc closes, focus returns):
  - **Fix pin**: customer, product, masked phone (`98XXX XXXXX`, never the full number), the coordinate field with Save pin, the Google Maps link check, and "Pin confirmed / not confirmed". No map (D4).
  - **Order**: the existing editor (details, status, location, owner lock, first delivery).
  - **Round setup**, **Plan options** (distribution mode, readiness, Optimize, run status, plan versions) and **Office & riders** (Office, Warehouse, rider profiles): the existing Phase 2 panels, shown in a wider drawer.
  - **Bulk assign** and **Same-building stops** are collapsible sections under the Orders table (they work alongside the table; the grouping flow edits orders while the panel is open).
  - Closing any drawer reloads the page's data.
- `ui/primitives.tsx` `Sheet`: drawers were positioned on the left (the dialog's default `left: 0` won); now `left-auto`. Added `wide`.
- Phase 2/4C explainer paragraphs on Bulk assign and Same-building stops were removed (no filler copy); error and result messages stay.

## Deviations
1. No Area column: orders have no area data, so the table shows the order code under the customer instead.
2. With a plan, the Orders table stays below the route cards (the reference replaces it) so orders stay reachable for edits, locks and priority.
3. New tools row (Round setup, Plan options, Office & riders) and the two collapsible sections are not in the references; they carry D1.
4. "Issue routes" is not here: it arrives with M5 (`issued_at`). The primary action after a plan exists is Re-plan.
5. The embedded Round setup / Plan options / Office & riders panels keep their existing copy and slate styling (including some links under 44 px: Open planning, Check in Google Maps) until M8.
6. The temporary "Earlier screens" footer and the old routes stay (the e2e specs use them); Import is still its own page until M5.
7. A plan's times show "≈ N min"; the "traffic-free estimate" wording is in Plan options.
8. OrderEditor: its Close button is hidden inside a drawer (the drawer has Close); "Planning stays blocked until this is fixed" removed.
9. `history.spec.ts` (M2) now imports its own round, so it no longer depends on the e2e database holding few rounds.

## Verification
- Frontend: typecheck; **175 unit tests** (6 new for the page: phone masking, summary and Fix pin drawer, route cards with distance/time and stop to order, out-of-date plan, 150 orders with a 100+ character name in one scroll box, no round); production build; `check:dist`; `npm audit` 0.
- Backend: no code change. 138 tests of the areas the page reads (orders, permissions, stop groups, round setup) pass; the full suite was not re-run.
- e2e (desktop and mobile): see the PR for the final result of `phase1`, `phase2`, `phase4c`, `history`, `live`. Specs were adapted to the new page (Fix pin drawer, order drawer, `order-row`, summary text) and one helper closes the drawer between steps.
- Screenshots on seeded synthetic data (`seed_prepare.py`): 1280 beside reference images 05, 03, 04 and 06 (`screenshots/compare/`), 390 beside the approved prototype, plus raw frames for an out-of-date plan, the Round setup / Plan options / Office & riders / order drawers, and 120 orders with long names. Checks: no horizontal overflow, no console errors, the 120-order page is 1563 px tall at 1280 and 2722 px at 390 (the table scrolls inside its card).
- Found by the screenshots and fixed: the drawer opened on the left; the screen-reader-only labels of the scrolling table stretched the page to 12 000 px.

## Not verified
No real phone, no screen reader. The wide drawers at 390 px are the old panels in a full-width drawer; they work but are not restyled. Checkboxes in the Bulk assign list are 20 px inside 44 px labels. No Make plan run was made on the real optimizer for the screenshots (the plan in them is seeded); planning itself is covered by the unchanged Phase 2 specs.
