# M6 report: the rider screen

Scope: the approved rider screen on real data. Frontend only: no API, migration or dependency change, no prototype code or synthetic data in the build.

## What changed
- **Next stop** fills the first screen: customer, product, order code, masked phone, the delivery note if there is one. Navigate (58 px), then Call and Completed (56 px, ink `#11110F` on teal), then Customer unavailable (56 px), at the bottom of the screen.
- **Customer unavailable** postpones, shows "Postponed · will return" and moves on once the server has saved it.
- **Return stop**: when nothing is Pending, the screen goes back to a Postponed customer.
- **Route complete**: check mark, "3 / 3 delivered", Done. Done opens another of the rider's rounds that still has work, or says "No other deliveries".
- **Full route** is folded under the actions. A row opens to that order's contact, note, Navigate, Call and status actions. A shared stop keeps one Navigate and separate customers.
- **Further down the page**: Recalculate my route, My setup (destination and confirmation), the Route card, round picker, Refresh, Log out. If one of them needs the rider, one line above the stop links to it.
- **Offline** shows "Offline · route from 09:30": the time the server last confirmed what is on screen. A tap without a connection says the save could not be confirmed and offers Retry. Nothing is stored or queued.
- **Update banner**: the first screen now ends above it, so it covers no action.
- Explainer paragraphs were removed from the stop, list, reroute and setup sections.

## Deviations from the references
1. **Completed asks once more** ("Delivered? You cannot undo this."). The reference has one tap, but a rider cannot reopen a Completed order. Cancel sits where Completed was, so a double tap cannot deliver.
2. The order code stands where the reference shows an area: orders have no area data.
3. Offline does not say "saved route" or "queued", because neither exists yet (D5).
4. In Full route, Completed and Postponed rows have no stop number (the API sends none) and stand before and after the Pending rows.
5. Customer unavailable is 56 px instead of 48, so the actions sit 8 px higher.
6. The Route card keeps its earlier look and text, as the owner asked in Phase 3. Only "below" became "shown" or "above", because the list is now above it.
7. After a postpone, the offer to recalculate is in its section under Full route, not on the first screen.

## Behaviour to know
- The server lets a rider complete only a Pending order. Completing a return stop therefore sends two changes: back to Pending, then Completed. If the second is not answered, the order shows as Pending with a Retry.
- With several Postponed orders, the return stop is the first by order code; the others are in Full route.
- With a very long name and note on a 360x640 phone, Call and Completed start below the fold (`raw/next-stop-360x640.png`).

## Verification
- Typecheck, 189 unit tests, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- Browser, desktop and mobile, all passing: phase1, phase2, phase3, phase3b, phase4a, 4b, 4c, 4d, history, live, the dev-shell spec, the FastAPI geolocation and offline-shell specs, the two real-Valhalla specs, and the new `rider-screen.spec.ts`. One 4D assertion first failed on the word "below" (deviation 6); the spec was updated and the whole file passed again.
- The older specs open every row automatically, because they check row content. `rider-screen.spec.ts` opens them by tapping and checks sizes, positions, colours, the double tap and offline.
- New unit tests: the return stop's two changes, a lost second answer, Done.
- Screenshots: `screenshots/compare/` has 7 states at 390 beside the references; `screenshots/raw/` has 14. No horizontal overflow, no target under 44 px, no console errors. The round was planned on the real local Valhalla tiles; the update-banner image comes from the offline-shell spec with mock deliveries.

## Not verified
- No real phone and no screen reader. Browser location is mocked.
- Backend tests were not run locally, because no backend file changed; CI runs them.
