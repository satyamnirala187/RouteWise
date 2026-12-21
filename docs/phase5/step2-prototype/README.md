# Step 2A: admin-workspace prototype (for owner review)

Clickable prototype at `/prototype/overview` (also `/orders`, `/riders`, `/plan`, `/live`, and `/prototype/rider` for the rider sample).
Code: `apps/web/src/prototype/`. It calls no API, stores nothing and replaces no production screen. Reloading resets it.
Remove it by deleting that folder and the one `/prototype/*` route (plus the `import`) in `App.tsx`.

Open it with the normal app running (the app still checks the session first), e.g. `http://localhost:5173/prototype/overview` in dev.
The "Scenario" menu in the dark strip jumps between states (needs attention, ready, plan ready with a snap warning, issued, out of date, stale/offline).

Screenshots: `screenshots/` (1280 px and 390 px). `capture.mjs` regenerates them and runs the overflow, touch-target and banner checks:
`node capture.mjs http://localhost:5198 screenshots` against `vite preview` of a build (it mocks `/api/**`, so no backend is needed).
