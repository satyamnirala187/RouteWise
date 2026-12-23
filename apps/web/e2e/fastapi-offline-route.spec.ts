/// <reference lib="dom" />
// Step 2A: the rider's saved route, in Chromium, against the BUILT app on a FastAPI server that the spec really STOPS (the page and the
// worker both get a refused connection), and once more with the browser's own offline mode. Read-only: nothing is queued.
// Customers are synthetic; plans use the recorded real-road matrices. Isolated e2e database only.
import { expect, test, type Page } from "@playwright/test";
import { Api, coords, expectNoHorizontalOverflow, P, PRIVATE_STRINGS, state } from "./phase2-helpers";
import { shooter } from "./phase3-helpers";
import { plannedRound } from "./phase4d-helpers";
import { connectScreen, E2E_DIST, install, run, signInAt, type ShellServer } from "./shell-server";

const shot = shooter("E2E_5_2A_SHOTS_DIR", "screenshots", "phase5/step2a");
const status = (p: Page) => p.locator("header").getByText(/^Offline · saved route from \d\d:\d\d$/);
const loginPage = (p: Page) => p.getByRole("button", { name: "Log in" });
const shownOrders = async (p: Page) => (await p.getByTestId("order-code").allTextContents()).map((s) => s.trim());

interface Saved { username: string; saved_at: number; rounds: { round_id: string }[] }
/** What is on the phone, read straight from IndexedDB; null when there is no database. */
const stored = (page: Page) => page.evaluate(async () => {
  if (!(await indexedDB.databases()).some((d) => d.name === "routewise")) return null;
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("routewise"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try { return await new Promise((ok, no) => { const r = db.transaction("snapshot").objectStore("snapshot").get("route"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { db.close(); }
}) as Promise<Saved | null>;

/** A rider signed in under the worker, with their route on screen and saved. */
async function riderOn(page: Page, server: ShellServer, rid: string, user = "p2_asha") {
  await install(page, server.origin);
  await signInAt(page, server.origin, user);
  await page.goto(`${server.origin}/rider?round=${rid}`);
  await expect(page.getByTestId("next-name")).toBeVisible();
  await expect.poll(async () => (await stored(page))?.rounds.some((r) => r.round_id === rid)).toBe(true);
}

test("airplane mode: after one online visit, reload and reopen show the rider's own route, its time, and no status change", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  await run(browser, async (server, ctx) => {
    let page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await riderOn(page, server, rid);
    // A delivery confirmed online is in the saved route too.
    const first = (await stored(page))!.saved_at;
    await page.getByTestId("next-completed").click();
    await page.getByRole("button", { name: "Yes, delivered" }).click();
    await expect(page.getByTestId("next-code")).toHaveText(routes.Asha[1]);
    await expect.poll(async () => (await stored(page))!.saved_at).toBeGreaterThan(first);
    await expect.poll(async () => JSON.stringify(await stored(page))).toContain('"status":"Completed"');
    const online = await shownOrders(page);
    expect([...online].sort()).toEqual([...routes.Asha].sort());

    await server.stop();
    await page.reload();
    await expect(status(page)).toBeVisible();
    await expect(page.getByTestId("next-code")).toHaveText(routes.Asha[1]);
    await shot(page, "offline-next-stop");
    await expect(page.getByTestId("next-navigate")).toHaveAttribute("href", /google\.com\/maps/);
    await expect(page.getByTestId("next-call")).toHaveAttribute("href", /^tel:/);
    await expect(page.getByTestId("next-completed")).toBeDisabled();
    await expect(page.getByTestId("next-unavailable")).toBeDisabled();
    await page.getByText("Full route").click();
    expect(await shownOrders(page)).toEqual(online);
    const row = page.locator(`[data-order="${routes.Asha.at(-1)}"]`);
    await row.locator("summary").click();
    for (const b of await row.getByTestId("status-actions").getByRole("button").all()) await expect(b).toBeDisabled();
    await expect(page.getByTestId("reroute")).toHaveCount(0);
    await expect(page.getByTestId("destination-card")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await shot(page, "offline-full-route");
    await page.getByRole("button", { name: "Refresh" }).click();   // still no server: the route stays
    await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
    await expect(status(page)).toBeVisible();

    await page.close();                                           // closed and opened again from the start address
    page = await ctx.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(server.origin + "/");
    await expect(status(page)).toBeVisible();

    await server.start(E2E_DIST);
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.locator("header").getByText("Online")).toBeVisible();
    await expect(page.getByTestId("next-completed")).toBeEnabled();

    // The browser's own offline mode, server running: the same, and it goes live by itself when the connection returns.
    await expect.poll(async () => (await stored(page))?.username).toBe("p2_asha");
    await ctx.setOffline(true);
    await page.reload();
    await expect(status(page)).toBeVisible();
    await ctx.setOffline(false);
    await expect(page.locator("header").getByText("Online")).toBeVisible();
  });
  await admin.ctx.dispose();
});

test("the phone holds only this rider's own issued route: no other rider, no Home or Custom point, no password or session token", async ({ browser }) => {
  const { admin, rid, routes } = await plannedRound();
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await riderOn(page, server, rid);
    const text = JSON.stringify(await stored(page));
    for (const code of routes.Asha) expect(text).toContain(code);
    for (const code of routes.Bilal) expect(text).not.toContain(code);
    const { csrf_token } = await (await page.request.get(server.origin + "/api/auth/session")).json();
    for (const s of [...PRIVATE_STRINGS, "Bilal", "p2_bilal", state.passwords.p2_asha, csrf_token, coords(P.home_r1)]) expect(text).not.toContain(s);
    expect(await page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length, dbs: (await indexedDB.databases()).map((d) => d.name) })))
      .toEqual({ local: 0, session: 0, dbs: ["routewise"] });
  });
  await admin.ctx.dispose();
});

test("log-out, another user's log-in and a deactivated account delete the saved route; an ended session alone does not", async ({ browser }) => {
  const { admin, rid } = await plannedRound();
  const dev = (await admin.json<{ id: string; username: string }[]>("/api/admin/riders")).find((r) => r.username === "p2_asha")!;
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    const offlineIsEmpty = async () => {
      expect(await stored(page)).toBeNull();
      await server.stop();
      await page.goto(server.origin + "/rider");
      await expect(connectScreen(page)).toBeVisible();
      await server.start(E2E_DIST);
    };
    await riderOn(page, server, rid);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(loginPage(page)).toBeVisible();
    await offlineIsEmpty();

    // The session ends without a log-out (cookie gone); then someone else logs in on this phone: a rider, and an admin.
    for (const other of ["p3_nia", "admin_e2e"]) {
      await riderOn(page, server, rid);
      await ctx.clearCookies();
      await page.reload();
      await expect(loginPage(page)).toBeVisible();
      expect((await stored(page))?.username).toBe("p2_asha");
      await signInAt(page, server.origin, other);
      await offlineIsEmpty();
      await ctx.clearCookies();
    }

    await riderOn(page, server, rid);
    await admin.ok("POST", `/api/admin/riders/${dev.id}/deactivate`);
    try {
      await page.reload();
      await expect(loginPage(page)).toBeVisible();
      await offlineIsEmpty();
    } finally { await admin.ok("POST", `/api/admin/riders/${dev.id}/reactivate`); }
  });
  await admin.ctx.dispose();
});

test("logging out without a connection deletes the route at once and ends the session at the next start", async ({ browser }) => {
  const { admin, rid } = await plannedRound();
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await riderOn(page, server, rid);
    const cookies = await ctx.cookies();
    await server.stop();
    await page.reload();
    await expect(status(page)).toBeVisible();
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(loginPage(page)).toBeVisible();
    expect(await stored(page)).toBeNull();

    await server.start(E2E_DIST);
    await page.goto(server.origin + "/rider");
    await expect(loginPage(page)).toBeVisible();                 // not signed back in by the cookie that was left
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    await ctx.addCookies(cookies);
    expect((await page.request.get(server.origin + "/api/auth/session")).status()).toBe(401);   // ended on the server, not only forgotten here
  });
  await admin.ctx.dispose();
});

test("the saved route is gone 18 hours after it was saved", async ({ browser }) => {
  const { admin, rid } = await plannedRound();
  await run(browser, async (server, ctx) => {
    const page = await ctx.newPage();
    await riderOn(page, server, rid);
    const { saved_at } = (await stored(page))!;
    await server.stop();
    const at = async (ms: number) => { await page.clock.setFixedTime(saved_at + ms); await page.reload(); };
    await at(18 * 3_600_000 - 60_000);
    await expect(page.locator("header").getByText(/^Offline · saved route from /)).toBeVisible();
    await at(18 * 3_600_000);
    await expect(connectScreen(page)).toBeVisible();
    await expect.poll(() => stored(page)).toBeNull();
  });
  await admin.ctx.dispose();
});
