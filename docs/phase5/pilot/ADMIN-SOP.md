# Admin: one round

## Before the riders leave
1. **Excel file** (.xlsx) with the columns `Name`, `Product`, `Contact`, `Location` (Google Maps link) and, if needed, `Delivery Instructions`. Format Contact as Text.
2. **Prepare → Import orders.** Problems are at the top of the list. Press **Import**.
3. **Fix … orders** until the button is gone. Put the pin at the gate where the rider stops, and look at it with **Check this pin in Google Maps**. Under Skipped rows, press **Fix row**.
4. **Round setup:** add each rider with vehicle, start and capacity (how many orders they can carry). Ask them to confirm in the app. Reload the page until every rider is **Ready**.
5. **Make plan.** It looks for the shortest total distance, so one rider may get everything. For an even split: **Plan options → Equal** first.
6. **Read the routes.** To move a customer: open the customer → **Owner lock** → **Save planning** → **Re-plan**.
7. **Issue routes.** Take a screenshot of the route cards. Hand out the parcels by these cards; each rider counts theirs.

## During the round
Keep **Live** open. It refreshes every 30 seconds.

| What happens | Do |
|---|---|
| "1 postponed" | Nothing. The customer comes back at the end of the route |
| Wrong phone number or note | Open the customer, correct it, **Save details**. The routes stay as they are |
| Wrong pin | The rider calls the customer. Correct the pin only if that does not help ¹ |
| Rider pressed Completed by mistake | Open the customer, Status **Pending**, **Save details** ¹ |
| "Saved routes are out of date" | Riders carry on in the same order |
| Site down, phone lost, rider cannot continue, wrong customer on a phone | [Stop rules](STOP-RULES.md) |

¹ This marks all routes as out of date.

> **Never Re-plan after Issue.** The new routes reach the phones at once, and a customer can move to a rider who does not have the parcel. The only exception is in the stop rules.

## After the round
1. Every rider: "Route complete", nothing "queued".
2. Live: Pending 0. Compare each rider's own count with **History**.
3. Fill in the [round log](PILOT-CRITERIA.md#round-log). Delete the screenshot.
4. **Not delivered** (still Postponed): put the customer into the next file, then set the old order to **Completed**. An open order makes the rider's phone start with the old round next time, and its customer details are never deleted. The round log keeps the true number.
