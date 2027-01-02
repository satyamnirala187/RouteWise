# Synthetic pilot: 3 rounds with made-up orders

Run on 2 January 2027 on this Mac: the built app on a local server, real Delhi road tiles, two simulated phones (Chromium). 48 made-up customers on 11 public places around North Campus.

## Verdict
**PASSED for everything a script can judge:** all 3 rounds, every limit, both zeros. One defect in the app was found and repaired on the way. One extra run stopped for a reason I could not find; see [Not explained](#not-explained).

**This is not the pilot.** Of the 15 measures in the [approved criteria](PILOT-CRITERIA.md), 5 could be judged here and passed, and for GPS only the logic was tested. The other 9 need people, roads or the baseline rounds. Nothing was deployed.

## Rounds
| | Round 1 | Round 2 | Round 3 |
|---|---|---|---|
| Orders (riders) | 12 (2) | 16 (2) | 20 (2) |
| Office time: Excel file to Issue ¹ | 2.1 s | 2.1 s | 2.1 s |
| Make plan (limit 30 s) | 1.3 s | 1.3 s | 1.3 s |
| Orders, Rider A / Rider B | 6 / 6 | 8 / 8 | 10 / 10 |
| Rider A, scooter from the Office: planned | 9.4 km, 18 min | 9.6 km, 20 min | 9.4 km, 18 min |
| Rider B, bike from the Warehouse: planned | 7.4 km, 13 min | 7.2 km, 11 min | 7.4 km, 13 min |
| Issue until both phones show their route, no tap | 29 s | 29 s | 29 s |
| Wrong customer or place (limit 0) | 0 | 0 | 0 |
| Status changes made | 15 | 19 | 23 |
| Lost, doubled or changed by themselves (limit 0) | 0 | 0 | 0 |
| Without a connection: 2 deliveries per rider, app closed and reopened | Rider A | both, site switched off | Rider B |
| Connection back until nothing is queued (limit 1 min) | 0.1 s | 14 and 15 s | 0.1 s |
| GPS recalculation, **simulated position**: worked / tried | 4 / 4 | 4 / 4 | 4 / 4 |
| Recalculation without GPS: worked / tried | 4 / 4 | 4 / 4 | 4 / 4 |
| Live equal to the riders' taps | yes | yes | yes |
| History: completed / not delivered | 11 / 1 | 15 / 1 | 19 / 1 |
| **Result** | **Pass** | **Pass** | **Pass** |

¹ The script's time, without waiting for riders. It clicks at once and never reads or thinks, so **this is not an office time and must not be compared with the baseline**. It only shows that the app itself does not hold the office up.

## What each round contained
Every file had one row without a product and one link without a pin, as in the [rehearsal](REHEARSAL.md); the office repaired both. Then:

- **Place and customer:** name, product, phone number, Call and Navigate of every stop on both phones were compared with the Excel rows, again after every recalculation. Before Issue the phones got nothing.
- **Statuses:** every order had to end with the last status tapped, after exactly the number of changes made.
- **Recalculation:** same customers, distance equal to the recorded road distances, never longer than keeping the old order. This held all 24 times.
- **Without GPS:** location refused, or only accurate to 500 m. The route stayed as it was; then the start or the last stop worked.
- **Live** refreshed by itself and was read four to five times per round; in rounds 1 and 3 also while deliveries still waited on a phone.
- **Nobody there:** Rider A delivered at the Return stop. For Rider B the office closed the order as Not delivered, with a reason.
- **Round 3, phone fails:** the office recorded Rider B's last delivery from paper.
- **History:** every customer once, with the right rider, status and reason; also when searching for one rider.

## Against the approved criteria
| Measure | Here |
|---|---|
| Make plan | Pass. On the 2 GB server: [1.8 s for 20 orders](../hosting/BENCHMARK-2GB.md) |
| Wrong place or customer | Pass, 0 |
| Statuses lost, doubled, changed | Pass, 0 |
| Connection back until nothing is queued | Pass, 15 s at most |
| Recalculation without GPS | Pass, 12 of 12 |
| Driven km per order; driven against planned km | Not judged: nobody drove. Neither ever counts |
| "My current location" outdoors | **Only the logic**, 12 of 12 with a simulated position. Real GPS is open |
| Office time | **Not judged**: needs a person and the 3 baseline rounds, which are not measured yet |
| Round time per order | **Not judged**: needs riders and the baseline |
| Wrong pins found on the road; wrong taps; calls; SOP alone; stops out of order | **Not judged**: needs people |

## Found and repaired
1. **A phone could stop refreshing and still say "Online".** One background request without an answer was enough, as can happen on a moving phone. Changes made by the office then no longer appeared by themselves. A recalculation without an answer could also block the rider's buttons. Both now give up after 10 seconds; the phone says "Offline" and tries again. Three new tests fail without the repair. *This was found while looking into item 2. The pilot rounds themselves did not hit it.*
2. **Test runs failed because the Mac fell asleep**, which froze the simulated phones. The power log shows it each time. `scripts/e2e.sh` now keeps the Mac awake from its first line to its last. This was not a fault in the app.
3. **An older test failed now and then** ("the saved route is gone 18 hours after it was saved"). It read the time of saving too early; a second save 88 ms later made the check wrong. It did the same with the app as it was before. The test is repaired and passed 25 of 25.

## Not explained
**One run of round 1 stopped and did not continue.** The app already had repair 1. The Mac had slept earlier in the same test run. The phones and Live went on refreshing, but the first recalculation was never sent. The test had no time limit on a tap, so it waited 15 minutes and did not say on what.

It did not come back in 12 complete runs of round 1 with the same app, one of them after the same kind of failure and one with everything frozen for 12 seconds. I cannot say whether the app or the test was the cause. Every tap now has a limit of 1 minute and names the button it waits for. **In the rehearsal on real phones, watch whether "Recalculate my route" can always be tapped.**

## Checks
**Can this test fail at all?** Six defects were planted one at a time: a lost status, a doubled status, a shifted place, a wrong Live count, a recalculation from the wrong point, a wrong History count. Each was caught.

**All other tests, with the repairs:** 581 API, 232 web, 264 routing (5 skipped), 158 browser (4 skipped) and 23 on the built app, this pilot included. All passed.

## Good to know
- **The same file can give a slightly different plan.** Every import gives the orders new internal numbers, and the solver depends on their order. In 12 tries with round 2 the total was between 16.8 and 17.5 km. Each plan is valid. Not changed: route quality is recorded and never counts.
- After the office records a delivery itself, Live says "Saved routes are out of date" until the end of the round, also when everything is delivered. The [admin page](ADMIN-SOP.md) says so (note 1).
- With the site switched off, sending starts up to 15 seconds after it is back. This is how it is built.

## Still open before the real pilot
The start list in the [criteria](PILOT-CRITERIA.md#start-only-when): rehearsal on the real server with real phones and GPS in the delivery area, step 10 of the server README, 3 baseline rounds, everybody has read their page, and your word.

## Run it again
`ROUTEWISE_E2E_LIVE=1 scripts/e2e.sh -c playwright.fastapi.config.ts e2e/fastapi-pilot.spec.ts` (about 8 minutes). Test: `apps/web/e2e/fastapi-pilot.spec.ts`.
