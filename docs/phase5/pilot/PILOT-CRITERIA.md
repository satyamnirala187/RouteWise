# Pilot: success and failure

**Approved by the owner on 24 December 2026:** 3 rounds, 2 riders, 10 to 20 orders per round, compared with 3 normal rounds that are measured first.

**Approved by the owner on 29 December 2026:** the two zeros, every Success limit and the rule for Passed. The other Failure limits and the rule for Failed are still proposals. No limit comes from real rounds yet. Base: the [pilot measurement plan](../../source/notion/RouteWise/10-Pilot.md).

## Start only when
- [ ] The [rehearsal](REHEARSAL.md) has passed on the server, GPS in the delivery area included.
- [ ] Step 10 of the [server README](../../../deploy/README.md) is done.
- [ ] Baseline: 3 normal rounds, planned today's way and of similar size, are in the round log.
- [ ] Admin and riders have read their page and the [stop rules](STOP-RULES.md), and the riders agreed to take part.
- [ ] The owner says start.

**Before each round:** `./backup.sh`, then copy the backups to the Mac. **Every week:** read `nightly.log`.

## Criteria
| | Measure | Success (approved) | Failure (proposal, except the two zeros) |
|---|---|---|---|
| **Time** | Office time: opening the Excel file to Issue, without waiting for riders | Rounds 2 and 3: up to 1.25 × baseline | Rounds 2 and 3: more than 1.5 × baseline |
| | Make plan | 30 seconds or less | More than 2 minutes |
| | Round time per delivered order | Not above baseline by round 3 | Round 3: more than 1.25 × baseline |
| **Errors** | App shows a wrong place or a wrong customer | **0** | **1: stop the pilot** |
| | Wrong pins found on the road | Up to 1 in 20 orders | More than 1 in 10 |
| | Wrong taps the admin corrects | Up to 1 per round | More than 3 per round |
| **GPS** | "My current location" works outdoors within two tries. Each rider tries twice per round | 8 of 10 or better | Below 7 of 10 |
| | Without GPS: **Recalculate my route** from the last stop or the start | Works every time | – |
| **Sync** | Statuses lost, doubled or changed by themselves | **0** | **1: stop the pilot** |
| | Connection back and app open, until nothing is queued | 1 minute or less | More than 5 minutes |
| **Admin effort** | Calls about the app | Up to 1 per rider and round | More than 3 per rider and round |
| | Admin manages with the one-page SOP alone | Rounds 2 and 3 | Not in round 3 |
| **Route quality** | Driven km per delivered order | Recorded, no limit | More than 1.1 × baseline, never the only reason |
| | Driven km against planned km | Recorded, no limit | More than 1.5 ×, never the only reason |
| | Stops a rider takes out of order | Up to 1 in 10 | More than 1 in 4 |

## Result
- **Passed:** both zeros hold in all rounds, and every other Success limit is met in at least 2 of 3. A limit that names its rounds must be met in those rounds.
- **Failed:** the pilot was stopped, or the same Failure limit, driven km excepted, was reached in 2 rounds.
- **Anything else:** repair, rehearse, run one more round.

The owner decides. Three rounds show whether RouteWise is usable, not how much it saves.

## Round log
One copy per round. No customer names, phone numbers or addresses. For baseline rounds, leave the app lines empty.

| | Rider A | Rider B |
|---|---|---|
| Date, weather, interruptions | | |
| Orders, stops | | |
| Left at / last delivery at | | |
| Odometer start / end | | |
| Planned km (route card) | | |
| Delivered / brought back, by the rider's own count | | |
| Completed / not delivered in History | | |
| Customer unavailable | | |
| GPS: worked / tried | | |
| Recalculate without GPS: worked / tried | | |
| Longest wait until nothing was queued | | |
| Stops out of order, and why | | |
| Wrong pins / wrong taps | | |
| Calls about the app | | |
| What was confusing? | | |

Office time: ______ · Make plan: ______ seconds · Admin needed help with: ______
