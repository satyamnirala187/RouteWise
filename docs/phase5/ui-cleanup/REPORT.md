# UI cleanup before hosting

Requested by the owner after step 2B. The deployment plan is paused. No migration, no new dependency.

## Rider
| Asked | Now |
|---|---|
| Remove the Route / Plan version card everywhere | Gone, also "No route has been planned". Without a route the screen says "No route yet" |
| Remove Round selector and Refresh; open the latest unfinished round | Done. The round list appears at the top only with two or more unfinished rounds, for example "Wed 23 Dec, 22:16 · 3 left" |
| Remove My setup and the file name line | Done |
| Simple destination choice, then only "Change destination" | Five choices and one button, Confirm destination. After that only Change destination |
| Recalculate: button and short status only | "Recalculate my route" and one line, for example "Route recalculated", "Waiting for a new plan", "You are outside the delivery area" |
| No phone number on the next stop | Removed. Call opens the dialler as before |
| Make "1 more customer at this stop" unmissable | Yellow box with an ink border: "+1 more customer at this stop" |
| Customer unavailable as a small button | Outlined button, 44 px high, centred under Call and Completed |

## Admin
| Asked | Now |
|---|---|
| Remove "Saved. If anything changed, the rider must confirm again." | "Saved." |
| Keep "Destination: Not chosen yet", remove "has not chosen a destination" | Done in Round setup and in Plan options |
| Same-building stops: remove the copy after grouping | "RW-001025, RW-001026 grouped." |

## No explainer copy anywhere
Also shortened or removed: distribution mode descriptions, planning limits paragraph, plan view notes, coordinate help, location and recalculation messages, "No connection" screen, update banner, log-out question.
Kept on purpose: error messages and how to fix a refused plan, "Delivered? You cannot undo this.", the warning before deactivating a rider, where road distances come from, and the OpenStreetMap credit (licence).

## Behaviour that changed with it
1. **The rider's page refreshes itself**: when it comes back to the front and every 30 seconds while open. Without a Refresh button a newly issued route would otherwise never appear.
2. **Confirm destination saves and confirms in one tap.** Before, these were two buttons. The rider no longer sees start, vehicle and capacity before confirming; the admin sees them in Round setup.
3. After a postpone there is no separate offer to recalculate; the button is always there.
4. A finished recalculation message has no Dismiss; the next status change removes it. If the result is unknown, Check again stays until it is known.
5. A round stays open when it is finished, until Done. Opening the app at another address keeps the open round.
6. "Latest" is by when the round was made. A newer round that waits for a destination opens before an older one with deliveries left; the round list is then on top.

The offline queue, its rules and its wording are unchanged. The server sends when a round was made, and shorter reasons for an unusable position.

## Verification
- **Unit**: 208 web tests, typecheck, production build, `check:dist`, `npm audit` 0 vulnerabilities.
- **Browser**: 156 tests on desktop and mobile, and 20 on the built app (offline queue, saved route, offline shell, geolocation), all on the final code. New `ui-cleanup.spec.ts` walks the rider states and admin drawers and fails if any removed text comes back or a page scrolls sideways.
- **Backend**: full suite, 534 passed, 3 skipped (opt-in live tiles).
- Older specs read the plan version, revision and "out of date" from invisible page attributes, because the card that showed them is gone. The checks themselves stayed.
- Found while testing and fixed: after finishing a round offline and reconnecting, the app could jump to another round instead of "Route complete".
- `screenshots/`: 390 px, six rider states, two offline states, four admin states.

## Not verified
- No real phone and no screen reader.
- The earlier Android check and older screenshots show the screens before this change.
