# Pilot: stop rules and rollback

Anybody may stop a round. Only the owner starts again. "Today's way" is how rounds are planned without RouteWise; keep the Excel file and the screenshot of the route cards ready for it.

## Stop the whole pilot at once
1. The app sends a rider to a wrong place although the pin in the file is right.
2. Somebody sees customers who are not theirs.
3. A status is lost, doubled or changes by itself.
4. A stranger had access to the server, or customer details turn up outside the app.

**Then:**
1. For 2 and 4, switch the site off. The data stays: `cd /opt/routewise/deploy && docker compose down`, **never with `-v`**.
2. Riders finish with the route on their phone; for 2, with the office's list. Write deliveries on paper.
3. Note the time, the rider, the order code (RW-…) and what was seen. No customer details.
4. Change nothing on the server until the cause is known: no update, no restore, nothing deleted.
5. For 2 and 4, the owner decides who must be told.

## Finish the round another way
| What happened | Do |
|---|---|
| Site does not open before Issue, or Make plan fails twice | Wait 15 minutes at most, then plan today's way |
| Site goes down after Issue | Riders carry on. The route stays on the phone for 18 hours and changes wait there. Nobody logs out |
| A rider's phone fails | The admin reads out the stops and ticks them on paper. After the round: open the customer, Status **Completed** or **Not delivered**, **Save details** |
| A phone is lost | **Office & riders → Edit → Deactivate → Yes, deactivate**, and leave it so until the next day. Without internet, the lost phone can show its route for up to 18 hours. The rider goes on as in the line above, or hands the parcels over as below |
| A rider stops | The steps below |

### A rider cannot continue
The person first, then the parcels. Rider B takes the parcels over.
1. All other riders: online, nothing "queued".
2. Open each Postponed customer of the rider who stopped: Status **Pending**, **Save details**.
3. **Round setup:** raise Rider B's capacity to the new total, delivered orders included, and **Save**. Then **Remove** the rider who stopped.
4. **Bulk assign:** lock the open customers of the rider who stopped to Rider B. All others stay with their rider by themselves.
5. Rider B: **Confirm destination** again.
6. Reload Prepare, press **Re-plan**. The new routes reach the phones at once. A customer whose new rider is not named is refused, never guessed.
7. Every rider still on the road: **Recalculate my route → My current location**, because the new routes start at the office.

## Rollback
| When | Do |
|---|---|
| Before Issue | Nothing has reached a phone. Leave the round and plan today's way |
| During a round | **No update and no restore.** A restore loses every status since the last backup |
| After the round | Check that nothing is "queued" on any phone, compare the riders' counts with History, run `./backup.sh`. Then one of the lines below |
| Trouble began with an update | [Server README](../../../deploy/README.md), step 8 |
| Data is damaged | Step 6 of the server README: restore, then enter from paper what happened since that backup |
| Cause unknown | `docker compose down`, and work today's way |

## Start again only when
- [ ] The cause is known and written down.
- [ ] The repair is merged, with a test that fails without it.
- [ ] The full [rehearsal](REHEARSAL.md) has passed again.
- [ ] The owner says so.
