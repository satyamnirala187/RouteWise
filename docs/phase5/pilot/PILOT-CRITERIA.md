# Pilot: success and failure

**Approved by the owner on 24 December 2026:** 3 rounds, 2 riders, 10 to 20 orders per round, compared with 3 normal rounds that are measured first.

The limits in the table are proposals; none comes from real rounds yet. Base: the [pilot measurement plan](../../source/notion/RouteWise/10-Pilot.md).

## Start only when
- [ ] The [rehearsal](REHEARSAL.md) has passed on the server, GPS in the delivery area included.
- [ ] It is clear who can log in to the server, and section 8 of the [hosting checklist](../hosting/CHECKLIST.md) is done.
- [ ] Baseline: 3 normal rounds, planned today's way and of similar size, are in the round log.
- [ ] Admin and riders have read their page and the [stop rules](STOP-RULES.md), and the riders agreed to take part.
- [ ] The owner says start.

**Before each round:** `./backup.sh`, then copy the backups to the Mac. **Every week:** read `nightly.log`.

## Criteria
| | Measure | Success | Failure |
|---|---|---|---|
| **Time** | Office time: opening the Excel file to Issue, without waiting for riders | Not above baseline | More than 1.5 × baseline |
| | Make plan | 30 seconds or less | More than 2 minutes |
| | Round time per delivered order | Not above baseline | More than 1.25 × baseline |
| **Errors** | App shows a wrong place or a wrong customer | **0** | **1: stop the pilot** |
| | Wrong pins found on the road | Up to 1 in 20 orders | More than 1 in 10 |
| | Wrong taps the admin corrects | Up to 1 per round | More than 3 per round |
| **GPS** | "My current location" works outdoors within two tries. Each rider tries twice per round | 9 of 10 or better | Below 7 of 10 |
| **Sync** | Statuses lost, doubled or changed by themselves | **0** | **1: stop the pilot** |
| | Connection back and app open, until nothing is queued | 1 minute or less | More than 5 minutes |
| **Admin effort** | Calls about the app | Up to 1 per rider and round | More than 3 per rider and round |
| | Admin manages with the one-page SOP alone | Rounds 2 and 3 | Not in round 3 |
| **Route quality** | Driven km per delivered order | Not above baseline | More than 1.1 × baseline |
| | Driven km against planned km | Up to 1.25 × | More than 1.5 × |
| | Stops a rider takes out of order | Up to 1 in 10 | More than 1 in 4 |

## Result
- **Passed:** both zeros hold in all rounds, and every other success value is met in at least 2 of 3.
- **Failed:** the pilot was stopped, or the same failure value came up in 2 rounds.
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
| Longest wait until nothing was queued | | |
| Stops out of order, and why | | |
| Wrong pins / wrong taps | | |
| Calls about the app | | |
| What was confusing? | | |

Office time: ______ · Make plan: ______ seconds · Admin needed help with: ______
