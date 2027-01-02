/// <reference lib="dom" />
// Synthetic pilot: the 3 rounds of docs/phase5/pilot/PILOT-CRITERIA.md in the built app, as the one-page SOPs describe them. One admin
// screen, one Live screen and two phones, on a server the spec can stop. Results: docs/phase5/pilot/SYNTHETIC-PILOT-REPORT.md.
//   ROUTEWISE_E2E_LIVE=1 scripts/e2e.sh -c playwright.fastapi.config.ts e2e/fastapi-pilot.spec.ts
// Without ROUTEWISE_E2E_LIVE it plans on the recorded matrices. Customers are synthetic, places public, the GPS position is MOCKED, and the
// admin is a script: its "office time" is what the app itself needs, never a person's time.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Api, camera, closeDrawer, ensureDepots, openDrawer, state } from "./phase2-helpers";
import { codesShown, dirUrl, orderCard, ordersOf, telUrl } from "./phase3-helpers";
import { PT, result, sequenceCodes, viewOf } from "./phase4d-helpers";
import { E2E_DIST, install, queued, run, savedRoute, signInAt } from "./shell-server";

type Row = (typeof state.pilot)[number]["rows"][number];
type Phone = {
  name: string; user: string; profile: string; start: string; end: string | null;   // end: a fixture place, or null for "Last stop"
  ctx: BrowserContext; page: Page; api: Api; left: string[]; postponed: string | null; last: string | null;
};
type Entry = { rider: string; status: "Pending" | "Postponed" | "Completed" | "Not delivered"; changes: number; reason: string };
type Plan = { provenance: { real_road: boolean; recorded: boolean }; routes: { rider: string; road_distance_m: number; road_duration_s: number; stops: { orders: { order_code: string }[] }[] }[] };

const RIDERS = [
  { name: "Test Rider A", user: "pilot_a", vehicle: "scooter", profile: "motor_scooter", start: "office", end: "office" },
  { name: "Test Rider B", user: "pilot_b", vehicle: "bike", profile: "motorcycle", start: "warehouse", end: null },
];
const OFFLINE = [["Test Rider A"], ["Test Rider A", "Test Rider B"], ["Test Rider B"]];   // round 2: the site itself is down
const MINUTE = 60_000;
const seconds = (since: number) => Math.round((Date.now() - since) / 100) / 10;
const header = (p: Page) => p.locator("header");
const next = (p: Page) => p.getByTestId("next-code");

/** Directed road metres between the public places, from the committed recording: an independent check of every distance the app shows. */
const ROAD = Object.fromEntries(RIDERS.map(({ profile }) => {
  const file = path.resolve(import.meta.dirname, `../../../tests/fixtures/recorded/valhalla_du_north_${profile}.json`);
  const elements = JSON.parse(readFileSync(file, "utf8")).elements as [string, string, string, number, number][];
  return [profile, new Map(elements.map(([from, to, , metres]) => [`${from}>${to}`, metres]))];
}));
const roadLength = (profile: string, places: string[]) =>
  places.slice(1).reduce((sum, to, i) => sum + (places[i] === to ? 0 : ROAD[profile].get(`${places[i]}>${to}`)!), 0);

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: MINUTE });   // a button that never becomes usable is reported as such

test.beforeAll(async () => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  for (const r of RIDERS) {
    state.passwords[r.user] = randomUUID();
    await admin.ok("POST", "/api/admin/riders", { username: r.user, display_name: r.name, default_vehicle: r.vehicle, place: "A", password: state.passwords[r.user] });
    const rider = await Api.login(r.user);
    await rider.ok("PUT", "/api/rider/availability", { online: true });
    await rider.ctx.dispose();
  }
  await admin.ctx.dispose();
});

state.pilot.forEach(({ workbook, rows }, index) => test(`pilot round ${index + 1}: ${rows.length} orders, 2 riders`, async ({ browser }) => {
  test.setTimeout(15 * MINUTE);
  const api = await Api.login("admin_e2e");
  const gps = { worked: 0, tried: 0, presses: 0 }, fallback = { worked: 0, tried: 0 };
  const syncs: number[] = [], toPhone: number[] = [];

  await run(browser, async (server, adminCtx) => {
    const admin = await adminCtx.newPage();
    await signInAt(admin, server.origin, "admin_e2e");
    await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();

    // ---------------------------------------------------------------- office: Excel file to a round that waits for its riders
    const noProduct = rows.find((r) => r.row === 3)!, noPin = rows.find((r) => r.row === 5)!;
    const opened = Date.now();
    await admin.getByLabel("Excel file").setInputFiles(workbook);
    await expect(admin.getByTestId("import-sheet")).toContainText(`${rows.length} rows found · 1 with errors · 1 to fix pin`);
    await admin.getByRole("button", { name: `Import ${rows.length - 1}, skip 1` }).click();
    await admin.getByRole("button", { name: "Fix 1 order" }).click();
    await expect(admin.getByRole("dialog")).toContainText(noPin.name);
    await admin.getByLabel(/^Set pin manually/).fill(`${noPin.lat}, ${noPin.lng}`);
    await admin.getByRole("button", { name: "Save pin" }).click();
    await expect(admin.getByText("Pin confirmed")).toBeVisible();
    await closeDrawer(admin);
    await admin.getByRole("button", { name: "Fix row 3" }).click();
    for (const [field, value] of [["Name", noProduct.name], ["Product", noProduct.product], ["Quantity", String(noProduct.quantity)], ["Contact", noProduct.contact], ["Google Maps link", noProduct.link]]) {
      await admin.getByRole("dialog").getByLabel(field, { exact: true }).fill(value);
    }
    await admin.getByRole("dialog").getByLabel("Place").selectOption("A");
    await admin.getByRole("button", { name: "Add order" }).click();
    await expect(admin.getByTestId("readiness")).toContainText(`${rows.length} ready`);
    await openDrawer(admin, "Round setup");
    const add = admin.getByTestId("add-rider");
    for (const r of RIDERS) {
      await add.getByLabel("Rider").selectOption({ label: `${r.name} (${r.user})` });
      await add.getByLabel("Capacity (orders)").fill(String(rows.length / 2));
      await add.getByLabel("Start").selectOption(r.start);
      await add.getByRole("button", { name: "Add rider" }).click();
      await expect(add.getByRole("status")).toContainText(`${r.name} added`);
    }
    await closeDrawer(admin);
    let office = Date.now() - opened;
    const rid = new URL(admin.url()).searchParams.get("round")!;

    // Every imported order is exactly its Excel row.
    const orders = await ordersOf(api, rid);
    const truth = new Map(rows.map((r) => [r.name, r]));
    const row: Record<string, Row> = Object.fromEntries(Object.values(orders).map((o) => [o.order_code, truth.get(o.customer_name)!]));
    expect(new Set(Object.values(row)).size).toBe(rows.length);
    for (const o of Object.values(orders)) expect(o).toMatchObject({ product: row[o.order_code].product, quantity: row[o.order_code].quantity, contact: row[o.order_code].contact, location: { lat: row[o.order_code].lat, lng: row[o.order_code].lng } });
    const placeOf = (code: string) => row[code].place;

    // ---------------------------------------------------------------- riders confirm (waiting for them is not office time)
    const phones: Phone[] = [];
    for (const r of RIDERS) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "allow" });
      camera(ctx);
      const page = await ctx.newPage();
      await install(page, server.origin);
      await signInAt(page, server.origin, r.user);
      await page.getByTestId("offer").getByRole("button", { name: "Accept" }).click();
      await page.getByRole("radio", { name: r.end ? "Office" : "Last stop" }).check();
      await page.getByRole("button", { name: "Confirm destination" }).click();
      await expect(page.getByTestId("confirmation")).toContainText("Destination confirmed");
      await expect(page.getByText("No route yet")).toBeVisible();
      phones.push({ ...r, ctx, page, api: await Api.login(r.user), left: [], postponed: null, last: null });
    }

    try {
      // -------------------------------------------------------------- office: Make plan to Issue
      const confirmed = Date.now();
      await admin.reload();
      await expect(admin.getByTestId("readiness")).toContainText("2 ready");
      const pressed = Date.now();
      await admin.getByRole("button", { name: "Make plan" }).click();
      await expect(admin.getByTestId("readiness")).toContainText("Ready to issue", { timeout: 2 * MINUTE });
      const makePlan = seconds(pressed);
      const reading = Date.now();
      const plan = await api.json<Plan>(`/api/admin/rounds/${rid}/plan`);
      expect(plan.provenance).toMatchObject({ real_road: true, recorded: process.env.ROUTEWISE_E2E_LIVE !== "1" });
      for (const p of phones) {
        const route = plan.routes.find((r) => r.rider === p.name)!;
        p.left = route.stops.flatMap((s) => s.orders.map((o) => o.order_code));
        expect(route.road_distance_m).toBe(roadLength(p.profile, [p.start, ...p.left.map(placeOf), ...(p.end ? [p.end] : [])]));
        await expect(admin.getByLabel(`${p.name}'s route`).getByTestId("stop-order")).toHaveText(p.left.map((c) => row[c].name));
        expect((await p.api.get(`/api/rider/rounds/${rid}/deliveries`).then((r) => r.text()))).not.toContain("Pilot ");   // nothing before Issue
        await expect(p.page.getByText("No route yet")).toBeVisible();
      }
      expect(phones.flatMap((p) => p.left).sort()).toEqual(Object.keys(orders).sort());   // every order once, none with two riders
      const checking = Date.now() - reading;
      await admin.getByRole("button", { name: "Issue routes" }).click();
      await expect(admin.getByTestId("readiness")).toContainText("Issued");
      const issued = Date.now();
      office += issued - confirmed - checking;

      const ledger: Record<string, Entry> = Object.fromEntries(phones.flatMap((p) => p.left.map((c) => [c, { rider: p.name, status: "Pending", changes: 0, reason: "" }])));
      const versions = Object.fromEntries(Object.entries(await ordersOf(api, rid)).map(([c, o]) => [c, o.version]));
      const mark = (code: string, status: Entry["status"], changes = 1, reason = "") => { Object.assign(ledger[code], { status, reason, changes: ledger[code].changes + changes }); };

      // -------------------------------------------------------------- what the rider sees, compared with the Excel rows
      const seesNext = async (p: Phone, code: string) => {
        const r = row[code], stop = p.page.getByTestId("next-customer");
        await expect(next(p.page)).toHaveText(code);
        await expect(p.page.getByTestId("next-name")).toHaveText(r.name);
        await expect(stop).toContainText(`${r.product} × ${r.quantity}`);
        await expect(stop.getByTestId("next-navigate")).toHaveAttribute("href", dirUrl(r.lat, r.lng));
        await expect(stop.getByTestId("next-call")).toHaveAttribute("href", telUrl(r.contact));
      };
      const seesRoute = async (p: Phone) => {
        expect(await codesShown(p.page.getByTestId("sequence"))).toEqual(p.left);
        for (const code of p.left) {
          const r = row[code], card = orderCard(p.page, code);
          await expect(card.getByTestId("customer")).toHaveText(r.name);
          await expect(card.getByTestId("product")).toHaveText(`${r.product} × ${r.quantity}`);
          await expect(card.getByTestId("contact")).toHaveText(`Contact: ${r.contact}`);
          await expect(card.getByTestId("navigate-link")).toHaveAttribute("href", dirUrl(r.lat, r.lng));
        }
      };
      const after = async (p: Phone) => {   // the screen once the change is made: the next customer, the return stop or the end
        const code = p.left[0] ?? p.postponed;
        if (code) await seesNext(p, code); else await expect(p.page.getByText("Route complete")).toBeVisible();
      };
      const deliver = async (p: Phone) => {
        const code = p.left.shift() ?? p.postponed!;
        await seesNext(p, code);
        await p.page.getByTestId("next-completed").click();
        await p.page.getByRole("button", { name: "Yes, delivered" }).click();
        mark(code, "Completed", code === p.postponed ? 2 : 1);   // a Postponed order returns to Pending first: two changes, one tap
        if (code === p.postponed) p.postponed = null;
        p.last = code;
        await after(p);
      };
      const unavailable = async (p: Phone) => {
        const code = p.left.shift()!;
        await seesNext(p, code);
        await p.page.getByTestId("next-unavailable").click();
        mark(code, "Postponed");
        p.postponed = code;
        await after(p);
      };

      /** Recalculate from one origin: the same customers, in an order no longer than keeping the old one, with the recorded road length. */
      const recalculate = async (p: Phone, press: () => Promise<unknown>, from: string) => {
        const revision = (await viewOf(p.api, rid)).plan!.rider_route!.revision?.number ?? 0;
        if (await p.page.getByTestId("reroute-open").isVisible()) await p.page.getByTestId("reroute-open").click();
        await press();
        await expect(result(p.page)).toContainText("Route recalculated", { timeout: MINUTE });
        const view = await viewOf(p.api, rid), codes = sequenceCodes(view);
        expect(view.plan!.rider_route!.revision!.number).toBe(revision + 1);
        expect([...codes].sort()).toEqual([...p.left].sort());
        const road = (order: string[]) => roadLength(p.profile, [from, ...order.map(placeOf), ...(p.end ? [p.end] : [])]);
        expect(view.plan!.rider_route!.road_distance_m).toBe(road(codes));
        expect(road(codes)).toBeLessThanOrEqual(road(p.left));
        p.left = codes;
        await seesRoute(p);
        await seesNext(p, codes[0]);
      };
      const current = (p: Phone) => p.page.getByTestId("reroute-current");
      const position = async (p: Phone, place: string, accuracy: number) => {
        await p.ctx.grantPermissions(["geolocation"], { origin: server.origin });
        await p.ctx.setGeolocation({ latitude: PT[place].lat, longitude: PT[place].lng, accuracy });
      };
      const byGps = async (p: Phone, place: string) => {
        gps.tried += 1;
        await position(p, place, 20);
        await recalculate(p, async () => {
          for (let press = 1; press <= 2; press++) {
            await current(p).click();
            gps.presses += 1;
            await expect(result(p.page)).toHaveAttribute("data-tone", /green|red|amber/, { timeout: MINUTE });
            if (await result(p.page).getAttribute("data-tone") === "green") return;
          }
        }, place);
        gps.worked += 1;
      };
      /** The location fails, nothing changes, and the rider goes on from the place the SOP names. */
      const withoutGps = async (p: Phone, problem: string, origin: "start" | "last", from: string) => {
        fallback.tried += 1;
        await recalculate(p, async () => {
          await current(p).click();
          await expect(result(p.page)).toContainText(problem);
          expect(sequenceCodes(await viewOf(p.api, rid))).toEqual(p.left);
          if (origin === "last") await expect(p.page.getByTestId("reroute-last")).toHaveText(`My last stop: ${row[p.last!].name}`);
          await p.page.getByTestId(`reroute-${origin}`).click();
        }, from);
        fallback.worked += 1;
      };

      // -------------------------------------------------------------- what the office sees, compared with the taps
      const live = await adminCtx.newPage();
      await live.goto(`${server.origin}/admin/live?round=${rid}`);
      const stat = (name: string) => live.getByText(name, { exact: true }).locator("xpath=following-sibling::p");
      /** Live by its own refresh, without a tap. `unsent`: delivered on a phone that has no connection yet. */
      const checkLive = async (unsent: string[] = [], stale = 0) => {
        const seen = Object.entries(ledger).map(([code, e]) => ({ rider: e.rider, status: unsent.includes(code) ? "Pending" : e.status }));
        const count = (status: string, rider?: string) => seen.filter((e) => e.status === status && (!rider || e.rider === rider)).length;
        await expect(stat("Completed")).toHaveText(`${count("Completed")} / ${rows.length}`, { timeout: MINUTE });
        await expect(stat("Pending")).toHaveText(String(count("Pending")), { timeout: MINUTE });
        const postponed = phones.filter((p) => count("Postponed", p.name) > 0).map((p) => `${p.name}: ${count("Postponed", p.name)} postponed`);
        await expect(stat("Attention")).toHaveText(String(postponed.length + stale));
        for (const line of postponed) await expect(live.getByTestId("attention")).toContainText(line);
        for (const p of phones) {
          const mine = seen.filter((e) => e.rider === p.name).length, open = count("Pending", p.name) + count("Postponed", p.name);
          const item = live.getByTestId("live-riders").getByRole("listitem").filter({ hasText: p.name });
          await expect(item).toContainText(`${count("Completed", p.name)} / ${mine}`);
          await expect(item).toContainText(open === 0 ? "Route complete" : count("Completed", p.name) === 0 ? "Waiting" : "Delivering");
        }
        await expect(live.getByText(`${count("Not delivered")} not delivered`)).toHaveCount(count("Not delivered") ? 1 : 0);
      };
      /** Nothing lost, doubled or changed by itself: each order has its last tapped status after exactly the changes that were made. */
      const checkStatuses = async () => {
        const now = await ordersOf(api, rid);
        expect(Object.fromEntries(Object.entries(now).map(([c, o]) => [c, [o.status, o.version - versions[c]]])))
          .toEqual(Object.fromEntries(Object.entries(ledger).map(([c, e]) => [c, [e.status, e.changes]])));
      };
      const recordInOffice = async (code: string, status: "Completed" | "Not delivered", reason = "") => {
        await admin.reload();
        await admin.getByRole("button", { name: `Edit ${row[code].name}`, exact: true }).click();
        const editor = admin.getByTestId("order-editor");
        await editor.getByLabel("Status").selectOption(status);
        if (reason) await editor.getByLabel("Reason").fill(reason);
        await editor.getByRole("button", { name: "Save details" }).click();
        await expect(editor).toContainText("Saved.");
        mark(code, status, 1, reason);
        await closeDrawer(admin);
      };

      // ============================================================== the round
      await Promise.all(phones.map(async (p) => {
        await expect(p.page.getByTestId("next-customer-label")).toHaveText(`Next stop · 1 of ${rows.length / 2}`, { timeout: MINUTE });   // no tap
        toPhone.push(seconds(issued));
      }));
      for (const p of phones) { await seesRoute(p); await seesNext(p, p.left[0]); }
      await checkLive();
      for (const p of phones) {
        await expect(p.page.getByTestId("pickup")).toContainText(`${rows.length / 2} orders · Office`);   // Place A, wherever the rider starts
        await p.page.getByRole("button", { name: "Picked up" }).click();
        await expect(p.page.getByTestId("pickup")).toHaveCount(0);
      }
      await expect(live.getByText(/^Picked up \d\d:\d\d$/)).toHaveCount(2, { timeout: MINUTE });

      for (const p of phones) await withoutGps(p, "Location is not allowed", "start", p.start);
      for (const p of phones) { await deliver(p); await byGps(p, "gps_r1"); await unavailable(p); }
      await checkLive();

      // Two deliveries without a connection, the app closed and opened in between. Meanwhile a rider with a connection goes on.
      const dark = phones.filter((p) => OFFLINE[index].includes(p.name));
      const siteDown = dark.length === 2;
      for (const p of dark) await expect.poll(async () => (await savedRoute(p.page))?.rounds.some((r) => r.round_id === rid)).toBe(true);
      if (siteDown) await server.stop(); else await dark[0].ctx.setOffline(true);
      const unsent: string[] = [];
      for (const p of dark) {
        await deliver(p); unsent.push(p.last!);
        await p.page.close();
        p.page = await p.ctx.newPage();
        await p.page.goto(server.origin);
        await expect(header(p.page)).toContainText(/Offline · saved route from \d\d:\d\d · 1 queued/);
        await deliver(p); unsent.push(p.last!);
        await expect(header(p.page)).toContainText("2 queued");
      }
      if (!siteDown) {
        await deliver(phones.find((p) => p !== dark[0])!);
        await checkLive(unsent);   // the office does not see what has not arrived, and is not told otherwise
      }
      if (siteDown) await server.start(E2E_DIST); else await dark[0].ctx.setOffline(false);
      const back = Date.now();
      await Promise.all(dark.map(async (p) => {
        await expect.poll(() => queued(p.page), { timeout: 5 * MINUTE }).toEqual([]);
        await expect(header(p.page)).toHaveText(/Online(?!.*queued)/, { timeout: 5 * MINUTE });
        syncs.push(seconds(back));
      }));
      await checkStatuses();
      await checkLive();

      for (const p of phones) { await byGps(p, placeOf(p.last!)); await position(p, "gps_r1", 500); await withoutGps(p, "GPS only accurate to 500 m", "last", placeOf(p.last!)); }

      // A delivers the rest and the customer who was unavailable. B's stays unreachable: the office closes it with a reason.
      const [a, b] = phones;
      while (a.left.length > 0 || a.postponed) await deliver(a);
      await expect(a.page.getByTestId("delivered")).toHaveText(`${rows.length / 2} / ${rows.length / 2} delivered`);
      const phoneDies = index === 2;   // round 3: B's phone fails before the last customer, and the office records it from paper
      while (b.left.length > (phoneDies ? 1 : 0)) await deliver(b);
      if (phoneDies) { await b.page.close(); await recordInOffice(b.left.shift()!, "Completed"); }
      else await expect(b.page.getByText("Return stop")).toBeVisible();
      await recordInOffice(b.postponed!, "Not delivered", "Nobody there");
      if (!phoneDies) {
        await expect(b.page.getByText("Route complete")).toBeVisible({ timeout: MINUTE });   // no tap
        await expect(b.page.getByTestId("delivered")).toHaveText(`${rows.length / 2 - 1} / ${rows.length / 2 - 1} delivered`);
      }
      await checkStatuses();
      await checkLive([], phoneDies ? 1 : 0);   // an admin's own Completed marks the saved routes out of date (Admin SOP, note 1)

      // -------------------------------------------------------------- History: every customer once, with the right rider, status and reason
      await admin.goto(`${server.origin}/admin/history`);
      const summary = `${rows.length - 1} completed · 1 not delivered`;
      await expect(admin.getByTestId("rounds").getByRole("button").first()).toContainText(`${rows.length} orders · ${summary}`);
      const expected = (rider?: string) => Object.entries(ledger).filter(([, e]) => !rider || e.rider === rider)
        .map(([c, e]) => [row[c].name, e.rider, e.status + e.reason, e.status === "Completed"]).sort();
      const shown = () => admin.getByTestId("deliveries").locator("tbody tr").evaluateAll((trs) => trs.map((tr) => {
        const cells = [...tr.querySelectorAll("td")].map((td) => td.textContent!);
        return [cells[1], cells[2].replace("Rider: ", ""), cells[3], /^\d\d:\d\d$/.test(cells[0])];
      }).sort());
      await expect.poll(shown).toEqual(expected());
      // Every delivery made on a phone has its photo, also the ones made offline; the office's own entries have none.
      const photos = rows.length - 1 - (phoneDies ? 1 : 0);
      await expect(live.getByTestId("live-photos").getByRole("listitem")).toHaveCount(photos, { timeout: MINUTE });
      const proof = admin.getByTestId("delivery-photo");
      await expect(proof).toHaveCount(photos);
      await expect(proof.getByText("No location")).toHaveCount(2);   // the first delivery of each phone, before location was allowed
      await expect(proof.filter({ hasText: /28\.\d{4}, 77\.\d{4} ±(20|500) m$/ })).toHaveCount(photos - 2);
      for (const img of await proof.getByRole("img").all()) {
        await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(512);
      }
      await admin.getByRole("searchbox").fill(b.name);
      await expect.poll(shown).toEqual(expected(b.name));

      // -------------------------------------------------------------- the limits that need no person, road or baseline
      console.log("PILOT-ROUND", JSON.stringify({
        round: index + 1, orders: rows.length, real_tiles: !plan.provenance.recorded, office_s: Math.round(office / 100) / 10, make_plan_s: makePlan,
        routes: plan.routes.map((r) => ({ rider: r.rider, orders: r.stops.flatMap((s) => s.orders).length, km: r.road_distance_m / 1000, min: Math.round(r.road_duration_s / 60) })),
        issue_to_phone_s: toPhone, gps, fallback, offline: siteDown ? "site down, both riders" : `no connection, ${dark[0].name}`, sync_s: syncs,
        status_changes: Object.values(ledger).reduce((n, e) => n + e.changes, 0), completed: rows.length - 1, not_delivered: 1,
      }));
      expect(makePlan).toBeLessThanOrEqual(30);
      expect(Math.max(...syncs)).toBeLessThanOrEqual(60);
      expect([gps, fallback]).toEqual([{ worked: 4, tried: 4, presses: expect.any(Number) }, { worked: 4, tried: 4 }]);
    } finally {
      for (const p of phones) { await p.ctx.close(); await p.api.ctx.dispose(); }
    }
  });
  await api.ctx.dispose();
}));
