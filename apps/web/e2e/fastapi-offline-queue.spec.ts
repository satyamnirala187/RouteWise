/// <reference lib="dom" />
// Step 2B: a rider's status changes without a connection, in Chromium, against the BUILT app on a FastAPI server that the spec really
// STOPS. Customers are synthetic; plans use the recorded real-road matrices. Isolated e2e database only.
import { expect, test, type Page } from "@playwright/test";
import { expectNoHorizontalOverflow, state } from "./phase2-helpers";
import { comeBack, edit, ordersOf, shooter } from "./phase3-helpers";
import { plannedRound } from "./phase4d-helpers";
import { E2E_DIST, queued, riderOn, run, savedRoute, signInAt } from "./shell-server";

const shot = shooter("E2E_5_2B_SHOTS_DIR", "screenshots", "phase5/step2b");
const header = (p: Page) => p.locator("header");
const next = (p: Page) => p.getByTestId("next-code");
const notSaved = (p: Page, code: string) => p.locator(`[data-testid=not-saved][data-order="${code}"]`);
const completed = async (p: Page) => { await p.getByTestId("next-completed").click(); await p.getByRole("button", { name: "Yes, delivered" }).click(); };
const unavailable = (p: Page) => p.getByTestId("next-unavailable").click();
const phone = { width: 390, height: 844 };

test("a whole route delivered with the server off: the queue survives reload and reopen, syncs by itself, and each change is applied once", async ({ browser }) => {
  test.setTimeout(90_000);
  const { admin, rid, routes } = await plannedRound();
  const [a, b, c, d] = routes.Asha;
  expect(routes.Asha).toHaveLength(4);   // equal mode, the default: 8 orders, 2 riders
  const before = await ordersOf(admin, rid);
  await run(browser, async (server, ctx) => {
    let page = await ctx.newPage();
    await page.setViewportSize(phone);
    await riderOn(page, server, rid);
    await server.stop();
    await page.reload();
    await completed(page);
    await expect(page.getByTestId("toast")).toContainText("Completed · waiting to sync");
    await expect(next(page)).toHaveText(b);
    await unavailable(page);
    await expect(next(page)).toHaveText(c);
    await expect(header(page)).toContainText(/Offline · saved route from \d\d:\d\d · 2 queued/);
    await page.getByText("Full route").click();
    await expect(page.getByTestId("waiting")).toHaveCount(2);
    await expectNoHorizontalOverflow(page);
    await shot(page, "offline-queued");

    await page.reload();
    await expect(next(page)).toHaveText(c);
    await expect(header(page)).toContainText("2 queued");
    await page.close();
    page = await ctx.newPage();
    await page.setViewportSize(phone);
    await page.goto(`${server.origin}/?round=${rid}`);
    await expect(next(page)).toHaveText(c);
    await expect(header(page)).toContainText("2 queued");

    await completed(page);
    await expect(next(page)).toHaveText(d);
    await completed(page);
    await expect(page.getByText("Return stop")).toBeVisible();   // the customer who was unavailable
    await expect(next(page)).toHaveText(b);
    await completed(page);
    await expect(page.getByText("Route complete")).toBeVisible();
    await expect(header(page)).toContainText("4 queued");
    await shot(page, "offline-complete");
    expect((await ordersOf(admin, rid))[a].version).toBe(before[a].version);   // nothing has reached the server

    await server.start(E2E_DIST);   // no tap and no browser event: the page notices by itself
    await expect(page.getByTestId("toast")).toContainText("4 updates saved", { timeout: 30_000 });
    await expect(header(page)).not.toContainText("queued");
    await expect(page.getByText("4 / 4 delivered")).toBeVisible();
    expect(await queued(page)).toEqual([]);
    const after = await ordersOf(admin, rid);
    expect([a, b, c, d].map((x) => [after[x].status, after[x].version - before[x].version])).toEqual([["Completed", 1], ["Completed", 3], ["Completed", 1], ["Completed", 1]]);
    for (const x of [a, b, c, d]) expect((await admin.get(`/api/admin/orders/${after[x].id}/photo`)).status()).toBe(200);   // each photo waited with its change
    await page.reload();
    await expect(page.getByText("4 / 4 delivered")).toBeVisible();
    expect(await ordersOf(admin, rid)).toEqual(after);
  });
  await admin.ctx.dispose();
});

test("two open tabs reconnecting at the same moment send each change once", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  const before = await ordersOf(admin, rid);
  await run(browser, async (server, ctx) => {
    const one = await ctx.newPage();
    await riderOn(one, server, rid);
    const two = await ctx.newPage();
    await two.goto(`${server.origin}/rider?round=${rid}`);
    await expect(two.getByTestId("next-name")).toBeVisible();
    const posts: string[] = [];
    ctx.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/status")) posts.push((r.postDataJSON() as { op_id: string }).op_id); });
    await ctx.setOffline(true);
    await unavailable(one);
    await expect(header(one)).toContainText("1 queued");
    await completed(one);
    await expect(header(one)).toContainText("2 queued");
    expect(await queued(one)).toHaveLength(2);
    posts.length = 0;
    await ctx.setOffline(false);
    await expect.poll(() => queued(one)).toEqual([]);
    for (const p of [one, two]) await expect(header(p)).not.toContainText("queued", { timeout: 15_000 });   // shown once the screen is left alone
    expect(posts).toHaveLength(2);
    expect(new Set(posts).size).toBe(2);
    const after = await ordersOf(admin, rid);
    expect(routes.Asha.slice(0, 2).map((x) => [after[x].status, after[x].version - before[x].version])).toEqual([["Postponed", 1], ["Completed", 1]]);
  });
  await admin.ctx.dispose();
});

test("a conflict: the server's change stays, the rider sees Not saved, also after a reload, and retries only what is still possible", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  const [a, b] = routes.Asha;
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await page.setViewportSize(phone);
    await riderOn(page, server, rid);
    await server.stop();
    await page.reload();
    await completed(page);
    await expect(next(page)).toHaveText(b);
    await unavailable(page);
    await expect(header(page)).toContainText("2 queued");
    await edit(admin, rid, a, { instructions: "Ring twice" });
    await edit(admin, rid, b, { status: "Completed" });

    await server.start(E2E_DIST);
    await comeBack(page);
    await expect(notSaved(page, a)).toContainText("Not saved: Completed");
    await expect(notSaved(page, a)).toContainText("· now Pending");
    await expect(notSaved(page, b)).toContainText("Not saved: Postponed");
    await expect(notSaved(page, b)).toContainText("· now Completed");
    await expect(notSaved(page, b).getByRole("button")).toHaveText(["Dismiss"]);
    await expect(header(page)).not.toContainText("queued");
    await expect(page.getByTestId("toast")).not.toContainText("saved");
    let now = await ordersOf(admin, rid);
    expect([now[a].status, now[a].instructions, now[b].status]).toEqual(["Pending", "Ring twice", "Completed"]);
    await expectNoHorizontalOverflow(page);
    await shot(page, "not-saved");

    await page.reload();
    await expect(notSaved(page, a)).toBeVisible();
    await notSaved(page, b).getByRole("button", { name: "Dismiss" }).click();
    await expect(notSaved(page, b)).toHaveCount(0);
    await notSaved(page, a).getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("toast")).toContainText(`${a} saved as Completed.`);
    await expect(page.getByTestId("not-saved")).toHaveCount(0);
    now = await ordersOf(admin, rid);
    expect([now[a].status, now[a].instructions]).toEqual(["Completed", "Ring twice"]);
    expect(await queued(page)).toEqual([]);
  });
  await admin.ctx.dispose();
});

test("a shared phone: another rider never sees or sends the first rider's changes; they hold no customer detail and go out when the first rider logs in again", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  const [a] = routes.Asha;
  const order = (await ordersOf(admin, rid))[a];
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await page.setViewportSize(phone);
    await riderOn(page, server, rid);
    await server.stop();
    await page.reload();
    await unavailable(page);
    await expect(header(page)).toContainText("1 queued");
    await page.getByRole("button", { name: "Log out" }).click();
    const ask = page.getByRole("dialog", { name: "1 update not sent" });
    await expect(ask).toBeVisible();
    await shot(page, "log-out-unsent");
    await ask.getByRole("button", { name: "Close" }).click();
    await expect(header(page)).toContainText("1 queued");
    await page.getByRole("button", { name: "Log out" }).click();
    await ask.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
    expect(await savedRoute(page)).toBeNull();

    await server.start(E2E_DIST);
    await signInAt(page, server.origin, "p2_bilal");
    await page.goto(`${server.origin}/rider?round=${rid}`);
    await expect(page.getByTestId("next-name")).toBeVisible();
    await expect(header(page)).toContainText("Online");
    await expect(header(page)).not.toContainText("queued");
    const [left, ...more] = await queued(page);
    expect(more).toEqual([]);
    expect(left).toEqual({ username: "p2_asha", op_id: expect.any(String), order_id: order.id, order_code: a, status: "Postponed", version: order.version });
    for (const detail of [order.customer_name, order.product, order.contact, state.passwords.p2_asha]) expect(JSON.stringify(left)).not.toContain(detail);
    expect((await ordersOf(admin, rid))[a].status).toBe("Pending");
    await page.getByRole("button", { name: "Log out" }).click();   // Bilal has nothing unsent, so nothing is asked
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();

    await signInAt(page, server.origin, "p2_asha");
    await expect.poll(async () => (await ordersOf(admin, rid))[a].status).toBe("Postponed");
    await expect.poll(() => queued(page)).toEqual([]);
  });
  await admin.ctx.dispose();
});

test("an expired session keeps the queue and asks to log in; nothing is lost", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await riderOn(page, server, rid);
    await ctx.setOffline(true);
    await completed(page);
    await expect(header(page)).toContainText("1 queued");
    await ctx.clearCookies();
    await ctx.setOffline(false);
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
    expect(await queued(page)).toHaveLength(1);
    await signInAt(page, server.origin, "p2_asha");
    await expect.poll(async () => (await ordersOf(admin, rid))[routes.Asha[0]].status).toBe("Completed");
  });
  await admin.ctx.dispose();
});
