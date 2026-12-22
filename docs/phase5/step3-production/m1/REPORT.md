# M1 report: admin shell and login (production)

Scope: the approved shell (Prepare / Live / History) and login styling on the real app. No API, schema or dependency change. Existing pages and sign-in/sign-out behaviour are kept. No prototype route, synthetic data or mock screen.

## What changed
- `components/AdminShell.tsx` (new): cream sidebar on a desktop (logo, black active pill, "Admin / North Campus", Log out); on a phone a compact top bar with the logo and the three pills. `components/Shell.tsx` is now the rider frame only (restyled in M6).
- `pages/LoginPage.tsx`: approved card, dashes and headline; same fields, same API call, same error handling.
- `App.tsx`: `/admin` redirects to `/admin/prepare` and keeps `?round=`; `/admin/prepare` is the existing Orders page for now; `/admin/live` and `/admin/history` are placeholders. `/admin/round`, `/plan`, `/import`, `/settings` are unchanged. The sign-in home for an admin is `/admin/prepare`.
- Tests: `AdminShell.test.tsx` (4); e2e selectors updated for "Log in" / "Log out" and `/admin/prepare`.

## Deviations (M1 only unless stated)
1. **Temporary "Earlier screens" row** (Round setup, Plan, Import, Office & riders) under the page content, so the old pages stay reachable. Not part of the approved navigation. Removed as they become drawers (M4/M5).
2. **Live and History are placeholders**: the approved header plus "Not available yet." No data. Built in M3 and M2.
3. **Prepare shows the old Orders page** (old styling, on the new cream canvas) until M4.
4. **Login copy**: card title "Log in" (reference: "Admin login", because riders use this page too); field "Username" (reference: "Email", because accounts are usernames, not emails); the reference's "Concept journey · synthetic data" line is not shown (the handover calls it presentation labelling). Button "Log in" matches the reference.
5. **"Log out"** (was "Sign out") for consistency with "Log in". The reference shows no log-out control: it sits in the sidebar footer on a desktop and at the end of the page on a phone.
6. **Nav pills are 44px tall** at every width (owner instruction), not the reference's ~37px at 1280. The 50px rhythm between items is kept.
7. Login is centred vertically, so the headline sits about 25px lower than in the reference frame. System sans instead of Noto Sans (owner decision). Same 1280 scaling approach as the prototype.
8. **Old pages are not restyled** and still contain targets under 44px (a 20px checkbox, the inline "Open planning" link, "Edit" buttons at 36px). They are replaced in M4/M5. The shell and login have none.

## Verification
- typecheck clean; 160 unit tests pass (153 + 3 from M0 + 4 new); production build; `check:dist` passes (no prototype route or synthetic-data label); `npm audit --audit-level=high`: 0.
- e2e: `phase1.spec` + `phase5a1-dev.spec` 10/10 (desktop and mobile); offline-shell specs (`playwright.fastapi.config.ts`) 10/10, including the update banner at scroll end on an admin page; `phase2.spec` 13/20 in the first run, the 7 failures were host stalls (1.2 to 16 minute durations against a 30 s timeout) and all 12 reruns of those tests passed.
- Screenshots (`screenshots/raw`, `screenshots/compare`): login, login error, Prepare, Live, History at 1280 (1920x1080 frames, compared with reference images 01, 03, 13, 15) and at 390 (compared with the approved prototype, since the handover has no phone images for admin), plus the keyboard-focus frame.
- Browser checks (`capture.mjs`): no horizontal overflow, no console errors, all shell and login targets at least 44px, focus ring 3px #0F766E with 3px offset on the first Tab stop. Rendered colours: canvas #FAF6EA, sidebar #FBF7EC, active pill #11110F with #FFF8E6 text, inactive #57534E.

## Not verified
phase3, phase3b, phase4a-d and the geolocation e2e specs (only selectors changed there; not run). No real phone, no screen reader. The mobile comparison is against the prototype, not a handover image.
