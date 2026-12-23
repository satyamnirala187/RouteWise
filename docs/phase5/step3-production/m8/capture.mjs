// M8 evidence: the drawers that replaced the old Round setup, Plan and Office & riders pages, at 1280x800 and 390x844, with overflow,
// target-size and console checks. Runs against the browser-test API (recorded real-road matrices). All people are synthetic.
// Usage: E2E_STATE=<state.json> node capture.mjs <baseUrl> <outDir>
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [] };
const browser = await chromium.launch();

async function session(username) {
  const context = await browser.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  await context.request.post("/api/auth/login", { data: { username, password: state.passwords[username] } });
  const { csrf_token } = await (await context.request.get("/api/auth/session")).json();
  const send = async (method, url, data) => {
    const r = await context.request.fetch(url, { method, headers: { "X-CSRF-Token": csrf_token }, ...(data?.multipart ? data : { data }) });
    if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${await r.text()}`);
    return r.json();
  };
  return { context, send };
}

const { context: adminContext, send } = await session("admin_e2e");
const depots = await send("GET", "/api/admin/depots");
for (const kind of ["office", "warehouse"]) {
  if (!depots[kind]) await send("PUT", `/api/admin/depots/${kind}`, { version: null, label: kind === "office" ? "Office" : "Warehouse", ...state.phase2.places[kind] });
}
const riderId = Object.fromEntries((await send("GET", "/api/admin/riders")).map((r) => [r.username, r.id]));

/** A round of eight orders with two riders; only Asha has confirmed. */
async function newRound() {
  const file = { name: "orders.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: readFileSync(state.phase2.workbook) };
  const preview = await send("POST", "/api/admin/imports", { multipart: { file } });
  const { round_id: id } = await send("POST", `/api/admin/imports/${preview.id}/commit`);
  for (const [user, vehicle, start] of [["p2_asha", "scooter", "office"], ["p2_bilal", "bike", "warehouse"]]) {
    await send("PUT", `/api/admin/rounds/${id}/riders/${riderId[user]}`, { vehicle, capacity: 5, start });
  }
  await confirm(id, "p2_asha", "office");
  return id;
}
async function confirm(id, user, kind) {
  const rider = await session(user);
  await rider.send("PUT", `/api/rider/rounds/${id}/destination`, { kind });
  const { config_version } = await rider.send("GET", `/api/rider/rounds/${id}`);
  await rider.send("POST", `/api/rider/rounds/${id}/confirm`, { config_version });
  await rider.context.close();
}

for (const [size, viewport] of [["1280", { width: 1280, height: 800 }], ["390", { width: 390, height: 844 }]]) {
  const id = await newRound();
  const context = await browser.newContext({ baseURL: base, viewport, deviceScaleFactor: 2, isMobile: size === "390", hasTouch: size === "390", storageState: await adminContext.storageState() });
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) report.consoleErrors.push(m.text()); });
  const shot = async (name, target) => {
    if (target) await target.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(150);
    const found = await page.evaluate(() => {
      const root = document.querySelector("dialog[open]") ?? document;
      const wide = [document.documentElement, ...document.querySelectorAll("dialog[open]")].some((e) => e.scrollWidth > e.clientWidth);
      const small = [...root.querySelectorAll("button, a, select, textarea, input:not([type=checkbox], [type=radio], [type=file]), label:has([type=checkbox], [type=radio])")]
        .map((e) => [e.getAttribute("aria-label") ?? e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.9).map(([t]) => t);
      return { wide, small };
    });
    if (found.wide) report.overflow.push(`${name}-${size}`);
    report.smallTargets.push(...found.small.map((t) => `${name}-${size}: ${t}`));
    await page.screenshot({ path: path.join(out, `${name}-${size}.png`) });
  };
  const drawer = page.getByRole("dialog");
  const tool = async (name) => {
    if (await drawer.count()) await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("group", { name: "Round tools" }).getByRole("button", { name }).click();
  };

  await page.goto(`/admin/prepare?round=${id}`);
  await page.getByTestId("order-row").first().waitFor();
  await shot("prepare");
  await tool("Round setup");
  await drawer.getByTestId("round-rider").first().waitFor();
  await shot("round-setup");
  await shot("round-setup-add", drawer.getByTestId("add-rider"));
  await tool("Plan options");
  await drawer.getByTestId("readiness-checklist").waitFor();
  await shot("plan-blocked");

  await confirm(id, "p2_bilal", "last_stop");
  await drawer.getByRole("button", { name: "Refresh readiness" }).click();
  await drawer.getByRole("button", { name: "Optimize routes" }).click();
  await drawer.locator('[data-testid=run-status][data-state=succeeded]').waitFor();
  await drawer.getByTestId("plan-view").waitFor();
  await shot("plan-ready");
  await shot("plan-saved", drawer.getByTestId("run-status"));
  await shot("plan-routes", drawer.getByRole("list", { name: "Routes" }));
  await shot("plan-history", drawer.getByTestId("plan-history"));
  await drawer.getByRole("radio", { name: /^Manual/ }).check();
  await drawer.getByText("Mode set to manual.").waitFor();
  await drawer.getByRole("button", { name: "Optimize routes" }).click();
  await shot("plan-refused", drawer.getByTestId("refusal"));

  await tool("Office & riders");
  await drawer.getByTestId("depot-office").waitFor();
  await shot("office-riders");
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Edit P2 Customer 1" }).click();
  await shot("order");
  await shot("order-planning", drawer.getByRole("form", { name: "Planning" }));
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByTestId("bulk-assign").locator("summary").click();
  await shot("bulk-assign", page.getByTestId("bulk-assign"));

  await context.route("**/api/auth/session", (r) => r.abort());
  await page.reload();
  await page.getByTestId("connect-screen").waitFor();
  await shot("connect");
  await context.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
