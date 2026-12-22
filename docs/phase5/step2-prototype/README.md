# Step 2 prototype: handover UI (owner review, not production)

Implements `routewise-ui-handover` (HANDOVER.md, 16 reference images, concept video) inside the prototype at `/prototype/*`.
Synthetic in-memory data only. No production screen, API, schema or dependency is changed.
Draft PR #28, do not merge.

- Admin: Prepare (orders + riders + plan on one page), Live, History (last 15 rounds). Rider: one mobile-first screen.
- Review URLs: `/prototype/login`, `/prototype/prepare`, `/prototype/live`, `/prototype/history`, `/prototype/rider`.
- `?clean=1` hides the prototype strip. `?state=<start|fix|ready|plan|issued|progress|complete|stale>` opens a scenario.

## Evidence

    cd apps/web && npx vite build --outDir <tmp> && npx vite preview --outDir <tmp> --port 5198
    node docs/phase5/step2-prototype/capture.mjs http://localhost:5198 <handover-dir>

- `screenshots/admin-1920/` one frame per reference image (1280x720 at 1.5x = 1920x1080), `screenshots/rider-390/`, `screenshots/admin-1280/`, `screenshots/admin-390/`.
- `screenshots/compare/` reference (left) beside implementation (right). Rider: reference phone region cropped.
- The script also checks overflow, touch targets, console errors, drawer focus/Esc/return, toast live region, update-banner overlap and computed colour tokens.

## Deviations (see the PR comment for the owner decisions needed)

1. White text on teal `#17BC92` (rider Completed) is 2.4:1. Built as specified; ink text would be 7.8:1. Owner decision needed.
2. Prototype strip (state select, Offline / Update banner toggles, links) is extra UI; hidden by `?clean=1`.
3. Font is the system sans fallback, not Noto Sans (no new dependency).
4. Rider name is 38px, so it wraps differently from the reference frame (58px in a scaled phone mock).
5. Plan card on the empty state reads `0 / 0` (reference `0 / 6`); reference clips the 6th order row, this shows it.
6. Login footer says "Prototype · synthetic data" (reference: "Concept journey").
7. Copy not in the references: "Pin not confirmed", sheet "Close", "No rounds match.", the Live state before issuing.
8. Rider "Done" is inert; the update banner uses production styling.
9. Admin at 1280 uses scaled fixed px, not pixel-identical. 16-round-complete-closing is a presentation frame, not built.
10. One production file touched: `index.css` imports `prototype/theme.css` (tokens only).

Not done: History/Live/offline data wiring, real phone and screen-reader checks.
