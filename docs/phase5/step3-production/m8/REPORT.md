# M8 report: cleanup and evidence

Scope: remove the old admin pages kept since M1 and move what is left to the approved style. Web app only: no backend behaviour, schema or dependency change.

## What changed
- **Removed**: the "Earlier screens" row and the pages `/admin/round`, `/admin/plan` and `/admin/settings`. These addresses now open Prepare. The admin has Prepare, Live and History only.
- **Kept, as drawers of Prepare** (D1): Round setup, Plan options, Office & riders. Every function of the old pages is still there. Round setup and Plan options link to each other.
- **Approved style** for the parts that still had the old one: Round setup, Plan options, plan view, order drawer, Bulk assign, Same-building stops, the "Connect to load your deliveries" screen and the update banner. Browser and installed-app colours match (`index.html`, manifest).
- **Explainer paragraphs removed** (no filler copy). Errors, limits, readiness reasons, distance source and the OpenStreetMap credit stay.
- **Mode save and a closed drawer**: if the admin closes Plan options while a mode is being saved and opens it again, the drawer waits for that save. It cannot plan with a mode it does not show.
- **Order coordinates** outside -90..90 / -180..180 are refused in the form, before a request.
- Unused code deleted (`Badges.tsx`, `useIsWide.ts`, the old buttons, cards and round picker).

## Left as it is
- The rider's Route card keeps its earlier look, at the owner's request (Phase 3 and 4D).
- The round cannot be changed inside a drawer. Close it, choose the round on Prepare, open it again.

## Verification
- Typecheck, 195 unit tests, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- Browser, desktop and mobile, all passing on the final code: 150 tests (phases 1 to 4, history, live, rider accounts, rider screen, dev shell), 10 against the built app served by FastAPI, and 4 on the real local Valhalla tiles (mocked geolocation).
- The specs that opened the old pages now open the drawers. Two steps in `phase4d.spec.ts` failed first because a page reload closes the drawer; the spec was corrected, not the app.
- To save time the specs ran in parallel from temporary copies of the repo, each with its own database and ports. The geolocation spec expects port 8021, failed on a changed port, and passed on 8021.
- `screenshots/`: 14 states at 1280 and 390 (`capture.mjs`). No horizontal overflow, no target under 44 px, no console errors. The drawers have no reference image among the 16, so there is no side-by-side comparison.

## Not verified
- No real phone and no screen reader. DECISIONS.md asks for one real Android check before the pilot; it is still open for the whole production UI.
- The backend suite was not run locally, because only one comment changed there; CI runs it.
