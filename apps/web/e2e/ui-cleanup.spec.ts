// The owner's UI cleanup before hosting: what a rider and an admin see at phone size, state by state, and what must no longer be there.
// Synthetic customers on public points, recorded real-road matrices.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Api, ensureDepots, expectNoHorizontalOverflow, gotoRound, gotoTool, newPage, prepareRound, riderIds, signIn, state } from "./phase2-helpers";
import { comeBack, newRound, ordersOf, plan, shooter } from "./phase3-helpers";
import { PT } from "./phase4d-helpers";

const page = shooter("E2E_UI_SHOTS_DIR", "screenshots", "phase5/ui-cleanup");
/** `screenOnly`: what fits on the screen (a drawer, a panel); otherwise the whole page. */
const shot = async (p: Page, name: string, screenOnly = false) => {
  if (!screenOnly) return page(p, name);
  const dir = process.env.E2E_UI_SHOTS_DIR ?? path.resolve(import.meta.dirname, "../../../docs/phase5/ui-cleanup/screenshots");
  mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, `${test.info().project.name}-${name}.png`) });
};
const GONE = /Plan version|My setup|No route has been planned|\.xlsx|Import \d|Phone \d|has not chosen a destination|must confirm again|re-optimize|Statuses, customers/;
const clean = async (p: Page) => { await expect(p.locator("body")).not.toContainText(GONE); await expectNoHorizontalOverflow(p); };

test("rider: from choosing a destination to a finished route, without cards, file names or explanations", async ({ browser }) => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  const rid = await newRound(admin);
  const ids = await riderIds(admin);
  await admin.ok("PUT", `/api/admin/rounds/${rid}/riders/${ids.p2_chitra}`, { vehicle: "scooter", capacity: 8, start: "office" });
  const rp = await newPage(browser);
  await signIn(rp, "p2_chitra");
  await gotoRound(rp, "/rider", rid);

  const offer = rp.locator(`[data-testid=offer][data-round="${rid}"]`);
  await clean(rp);
  await shot(rp, "rider-0-offer");
  await offer.getByRole("button", { name: "Accept" }).click();
  await expect(rp.getByTestId("no-deliveries")).toHaveText("No route yet");
  const destination = rp.getByTestId("destination-card");
  await expect(destination.getByRole("button")).toHaveText(["Confirm destination"]);
  await expect(destination.getByRole("button")).toBeDisabled();
  await clean(rp);
  await shot(rp, "rider-1-choose-destination");
  await destination.getByRole("radio", { name: "Office" }).check();
  await destination.getByRole("button", { name: "Confirm destination" }).click();
  await expect(destination.getByRole("button")).toHaveText(["Change destination"]);
  await expect(destination.getByRole("radio")).toHaveCount(0);
  await shot(rp, "rider-2-confirmed-waiting");

  // Two customers in one building, then the admin plans and issues: the route appears without a tap.
  const by = Object.values(await ordersOf(admin, rid));
  await admin.ok("POST", `/api/admin/orders/${by[1].id}/pin`, { version: by[1].version, ...PT.kirori_mal });
  const pair = Object.values(await ordersOf(admin, rid)).slice(0, 2);
  await admin.ok("POST", `/api/admin/rounds/${rid}/stop-groups`, { orders: pair.map((o) => ({ id: o.id, version: o.version })) });
  const first = (await ordersOf(admin, rid))[pair[0].order_code];
  await admin.ok("PUT", `/api/admin/orders/${first.id}/priority`, { version: first.version, first_priority: true });
  await plan(admin, rid);
  await comeBack(rp);
  await expect(rp.getByTestId("next-others")).toHaveText("+1 more customer at this stop");
  await expect(rp.getByTestId("next-others")).toHaveCSS("background-color", "rgb(247, 190, 10)");
  await expect(rp.getByTestId("next-call")).toHaveAttribute("href", /^tel:/);
  await expect(rp.getByRole("button", { name: "Recalculate my route" })).toBeEnabled();
  await expect(rp.getByRole("button", { name: "Refresh" })).toHaveCount(0);
  await clean(rp);
  await shot(rp, "rider-3-shared-stop");

  await rp.getByTestId("reroute-open").click();
  await shot(rp, "rider-4-recalculate-from");
  await rp.getByTestId("reroute-start").click();
  await expect(rp.getByTestId("reroute-status")).toHaveText("Route recalculated");
  await clean(rp);
  await shot(rp, "rider-5-recalculated");
  await rp.context().close();
  await admin.ctx.dispose();
});

test("rider: the round list appears only with two unfinished rounds, and names no file", async ({ browser }) => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  const id = `one_round_${test.info().project.name}`;
  await admin.ok("POST", "/api/admin/riders", { display_name: "Synthetic Rider", username: id, password: "synthetic-password-1", default_vehicle: "scooter", place: "A" });
  const rider = (await riderIds(admin))[id];
  state.passwords[id] = "synthetic-password-1";
  const phone = await Api.login(id);
  await phone.ok("PUT", "/api/rider/availability", { online: true });
  const join = async () => { const rid = await newRound(admin); await admin.ok("PUT", `/api/admin/rounds/${rid}/riders/${rider}`, { vehicle: "scooter", capacity: 8, start: "office" }); await phone.ok("POST", `/api/rider/rounds/${rid}/offer`, { accept: true }); return rid; };
  const one = await join();
  const rp = await newPage(browser);
  await rp.goto("/login");
  await rp.getByLabel("Username").fill(id);
  await rp.getByLabel("Password").fill("synthetic-password-1");
  await rp.getByRole("button", { name: "Log in" }).click();
  await expect(rp.getByTestId("delivery-view")).toHaveAttribute("data-round", one);
  await expect(rp.getByRole("combobox", { name: "Round" })).toHaveCount(0);
  const two = await join();
  await comeBack(rp);
  await expect(rp.getByRole("combobox", { name: "Round" }).locator("option")).toHaveText([/no route yet$/, /no route yet$/]);
  await clean(rp);
  await shot(rp, "rider-6-two-rounds");
  await rp.goto("/rider");
  await expect(rp.getByTestId("delivery-view")).toHaveAttribute("data-round", one);   // the oldest unfinished one opens
  await rp.getByRole("combobox", { name: "Round" }).selectOption(two);
  await expect(rp.getByTestId("delivery-view")).toHaveAttribute("data-round", two);
  await rp.context().close();
  await admin.ctx.dispose();
});

test("rider: nothing moves under the thumb: a refresh waits for an open question, a finger on the screen and a quiet moment", async ({ browser }) => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  const rid = await newRound(admin);
  await prepareRound(admin, rid, [{ user: "p2_dev", vehicle: "bike", capacity: 8, start: "warehouse", kind: "warehouse" }]);
  const [a, b, c] = (await plan(admin, rid)).Dev;
  const rp = await newPage(browser);
  await signIn(rp, "p2_dev");
  await gotoRound(rp, "/rider", rid);
  const code = rp.getByTestId("next-code");
  const complete = async (x: string) => { const o = (await ordersOf(admin, rid))[x]; await admin.ok("PATCH", `/api/admin/orders/${o.id}`, { version: o.version, status: "Completed" }); };
  /** Ask for a refresh, and see that for two seconds nothing on the screen moves. */
  const still = async (target: string) => {
    const box = await rp.getByTestId(target).boundingBox();
    await comeBack(rp);
    await rp.waitForTimeout(2000);
    expect(await rp.getByTestId(target).boundingBox()).toEqual(box);
  };

  // "Delivered?" is open while the admin completes that very order.
  await expect(code).toHaveText(a);
  await rp.getByTestId("next-completed").click();
  await complete(a);
  await still("next-confirm");
  await expect(code).toHaveText(a);
  await rp.getByRole("button", { name: "Cancel" }).click();
  await rp.waitForTimeout(2000);
  await expect(code).toHaveText(a);                                  // just tapped: not yet
  await expect(code).toHaveText(b, { timeout: 10_000 });             // quiet: now

  // The same with a finger on the screen.
  const box = (await rp.getByTestId("next-name").boundingBox())!;
  await rp.mouse.move(box.x + 5, box.y + 5);
  await rp.mouse.down();
  await complete(b);
  await still("next-unavailable");
  await expect(code).toHaveText(b);
  await rp.mouse.up();
  await expect(code).toHaveText(c, { timeout: 10_000 });
  await rp.context().close();
  await admin.ctx.dispose();
});

test("admin: Round setup and Same-building stops say what is true and nothing more", async ({ browser }) => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  const rid = await newRound(admin);
  await prepareRound(admin, rid, [{ user: "p2_asha", vehicle: "scooter", capacity: 5, start: "office", kind: "office" }]);
  const ids = await riderIds(admin);
  await admin.ok("PUT", `/api/admin/rounds/${rid}/riders/${ids.p2_bilal}`, { vehicle: "bike", capacity: 5, start: "warehouse" });
  const by = Object.values(await ordersOf(admin, rid));
  await admin.ok("POST", `/api/admin/orders/${by[1].id}/pin`, { version: by[1].version, ...PT.kirori_mal });

  const ap = await newPage(browser);
  await signIn(ap, "admin_e2e");
  await gotoTool(ap, "Round setup", rid);
  const bilal = ap.getByTestId("round-rider").filter({ hasText: "Bilal" });
  await expect(bilal.getByTestId("destination-kind")).toHaveText("Destination: Not chosen yet");
  await clean(ap);
  await shot(ap, "admin-1-round-setup", true);
  await bilal.getByLabel("Capacity for Bilal").fill("6");
  await bilal.getByRole("button", { name: "Save setup for Bilal" }).click();
  await expect(bilal.getByRole("status")).toHaveText("Saved.");
  await bilal.scrollIntoViewIfNeeded();
  await shot(ap, "admin-2-saved", true);
  await gotoTool(ap, "Plan options", rid);
  await expect(ap.getByTestId("configuration-blockers")).toContainText("Bilal has not accepted this round yet");
  await clean(ap);
  await shot(ap, "admin-3-plan-options", true);
  await gotoRound(ap, "/admin/prepare", rid);
  const panel = ap.getByTestId("stop-groups");
  await panel.locator("summary").click();
  await panel.getByRole("button", { name: "Group as one stop" }).click();
  await expect(panel.getByRole("status")).toHaveText(`${by[0].order_code}, ${by[1].order_code} grouped.`);
  await clean(ap);
  await panel.scrollIntoViewIfNeeded();
  await shot(ap, "admin-4-same-building", true);
  await ap.context().close();
  await admin.ctx.dispose();
});
