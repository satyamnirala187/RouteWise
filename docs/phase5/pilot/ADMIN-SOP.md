# Admin: one round

## Before the riders leave
1. **Excel file** (.xlsx) with the columns `Name`, `Product`, `Contact`, `Location` (Google Maps link), `Quantity` (1 to 9999), `Place` (A or B) and, if needed, `Delivery Instructions`. Format Contact as Text. One file is one round and has one place: orders from Place A (the Office) and Place B (the Warehouse) need two files.
2. **Prepare → Import orders.** Problems are at the top of the list. Press **Import**.
3. **Fix … orders** until the button is gone. Put the pin at the gate where the rider stops, and look at it with **Check this pin in Google Maps**. Under Skipped rows, press **Fix row**.
4. **Round setup:** add each rider with vehicle, start and capacity (how many orders they can carry). Only riders of the round's place are offered; a rider's place is set in **Office & riders**. A rider marked **Offline** must switch to Online on their phone first. Adding a rider offers them the round: **Offered** until they accept, **Rejected** if they say no. Then they confirm where their route ends. Reload the page until every rider is **Ready**.
5. **Make plan.** It splits the orders evenly. **Plan options → Smart** looks only for the shortest total distance; if it warns that a rider has none, go back to **Equal** and **Re-plan**.
6. **Read the routes.** To move a customer: open the customer → **Owner lock** → **Save planning** → **Re-plan**.
7. **Issue routes.** Take a screenshot of the route cards. Hand out the parcels by these cards; each rider counts theirs.

## During the round
Keep **Live** open. It refreshes every 30 seconds. It also shows when each rider picked up, and the photo of every delivery with its time and place; a tap opens the photo or the map.

| What happens | Do |
|---|---|
| "1 postponed" | Nothing. The customer comes back at the end of the route |
| Nobody there at the Return stop either | Open the customer, Status **Not delivered**, write the reason, **Save details**. The rider brings the parcel back; the customer leaves the phone |
| A rider's camera does not work | Open the customer, Status **Completed**, **Save details** ¹. There is no photo then |
| Wrong phone number or note | Open the customer, correct it, **Save details**. The routes stay as they are |
| Wrong pin | The rider calls the customer. Correct the pin only if that does not help ¹ |
| Rider pressed Completed by mistake | Open the customer, Status **Pending**, **Save details** ¹ |
| "Saved routes are out of date" | Riders carry on in the same order |
| Site down, phone lost, rider cannot continue, wrong customer on a phone | [Stop rules](STOP-RULES.md) |

¹ This marks all routes as out of date.

> **No Re-plan after Issue**, except in the stop rules. Every customer stays with their rider, but the new routes reach the phones at once and start at the office again. A rider who wants a better order uses **Recalculate my route**.

## After the round
1. Every rider: "Route complete", nothing "queued".
2. Live: Pending 0, nothing postponed. Close what is left as **Not delivered**, never as Completed. An open order makes the rider's phone start with this round next time, and its customer details are never deleted.
3. Compare each rider's own count with **History**: completed and not delivered. The delivery photos are there too, for 15 days.
4. Fill in the [round log](PILOT-CRITERIA.md#round-log). Delete the screenshot.
5. Put the customers who were not delivered into the next file.
