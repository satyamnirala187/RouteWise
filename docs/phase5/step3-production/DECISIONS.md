# Production UI adoption: owner decisions (D1-D8 and extras)

Recorded from the owner's approval of the production implementation plan. The approved prototype (draft PR #28, not merged) is the visual reference only; it never ships. Source of the look: the owner's `routewise-ui-handover` package (tokens, 16 reference images).

| # | Decision |
|---|---|
| D1 | All Phase 2-4 features stay, as drawers or sections inside Prepare and Live. No fourth nav item. No per-drawer sign-off if the approved drawer style is followed and no filler copy is added. |
| D2 | Add `delivery_rounds.issued_at`. Riders see routes only after "Issue routes". Re-plans after the first issue stay live automatically. Existing rounds that already have a plan are backfilled as issued. |
| D3 | Partial import approved. The admin explicitly chooses it: valid rows import, invalid rows go to a fix queue. Default behaviour stays all-or-nothing. |
| D4 | No fake map. The Fix-pin drawer uses the location link / coordinate check in the approved layout. |
| D5 | No fake offline snapshot or queue. Rider UI first; real offline work (Phase 5) after the production UI. |
| D6 | History shows the last 15 rounds and deletes nothing. Retention is decided separately, before the pilot. |
| D7 | Rider-account controls (create, set password, deactivate) are required before the pilot. Milestone M7. |
| D8 | "Attention" = a postponed order awaiting return, a stale route, a rider whose end point is outdated, or a failed run. Round labels from `created_at` in IST: Morning before 12:00, Afternoon 12:00-15:59, Evening from 16:00, plus the date. |
| Extra | A simple round selector appears when more than one round exists; the default is the latest. |
| Extra | System sans font; no font dependency. |

## Milestones

M0 tokens and primitives (this change, no behaviour change) - M1 shell and login - M2 History - M3 Live - M4 Prepare part 1 - M5 Prepare part 2 (import, plan, issue) - M6 rider - M7 rider-account controls - M8 cleanup and evidence. Each milestone is its own branch from main and its own PR.

## Rules for every milestone

- New branch from current `origin/main`; copy from the prototype, never merge PR #28.
- `npm run check:dist` fails a build that contains the prototype route, the synthetic-data label or `src/prototype`; it runs in CI after `vite build`.
- Every status change keeps the `input_version` / `route_version` split; order statuses stay Pending / Postponed / Completed; no device position is stored or logged.
- Screenshot comparison against the 16 reference images (admin 1920/1280/390, rider 390) and one real Android check before the pilot; real-phone results are recorded as owner-reported.
