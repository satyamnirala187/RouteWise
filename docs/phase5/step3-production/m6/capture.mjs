// M6 evidence: the rider screen at 390x844 @2 (plus 360x640 and 1280), beside the approved references, with checks. The round is imported, planned on
// the real local Valhalla tiles (ROUTEWISE_E2E_LIVE=1 server) and issued through the API; the rider's part goes through the page. Customers are synthetic.
// Usage: E2E_STATE=<state.json> PY=<python> node capture.mjs <baseUrl> <outDir>
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], mainActions: [], consoleErrors: [] };
const LONG = ["Venkatanarasimharajuvaripeta Subramaniam-Krishnamoorthy", "Extra large corrugated packaging box, handle with care", "9834500123", "28.6895,77.2113", "Back gate, third floor, ring twice and wait for the guard"];
const NORMAL = ["Priya Singh", "Desk lamp", "9834500123", "28.6895,77.2113", null];
const book = (third) => execFileSync(process.env.PY, ["-c", `
import io, json, sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
for r in [["Name", "Product", "Contact", "Location", "Delivery Instructions"], ["Ananya Sharma", "Notebook set", "9814500123", "https://www.google.com/maps?q=28.6906,77.2056", None],
          ["Rahul Verma", "Water bottle", "9824500123", "https://www.google.com/maps?q=28.6877,77.2138", None], json.loads(sys.argv[1])]: ws.append(r)
b = io.BytesIO(); wb.save(b); sys.stdout.buffer.write(b.getvalue())`, JSON.stringify(third.map((v, i) => (i === 3 ? `https://www.google.com/maps?q=${v}` : v)))]);

const browser = await chromium.launch();
async function session(user) {
  const ctx = await browser.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  await ctx.request.post("/api/auth/login", { data: { username: user, password: state.passwords[user] } });
  const { csrf_token } = await (await ctx.request.get("/api/auth/session")).json();
  return async (method, url, data, multipart) => {
    const r = await ctx.request.fetch(url, { method, data, multipart, headers: { "X-CSRF-Token": csrf_token } });
    if (!r.ok()) throw new Error(`${method} ${url} ${r.status()} ${await r.text()}`);
    return r.json();
  };
}
const admin = await session("admin_e2e"), asha = await session("p2_asha");
const depots = await admin("GET", "/api/admin/depots");
for (const [kind, lat, lng] of [["office", 28.6883, 77.2148], ["warehouse", 28.6868, 77.2104]]) {
  if (!depots[kind]) await admin("PUT", `/api/admin/depots/${kind}`, { version: null, label: kind === "office" ? "Office" : "Warehouse", lat, lng });
}
const rider = (await admin("GET", "/api/admin/riders")).find((r) => r.username === "p2_asha").id;
/** A round of three orders for one rider; `issue` false leaves it waiting for the rider's confirmation. */
async function round(third, issue = true) {
  const preview = await admin("POST", "/api/admin/imports", undefined, { file: { name: "customers-today.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: book(third) } });
  const { round_id: id } = await admin("POST", `/api/admin/imports/${preview.id}/commit`);
  await admin("PUT", `/api/admin/rounds/${id}/riders/${rider}`, { vehicle: "scooter", capacity: 4, start: "office" });
  await asha("PUT", `/api/rider/rounds/${id}/destination`, { kind: "office" });
  if (!issue) return id;
  const { config_version } = await asha("GET", `/api/rider/rounds/${id}`);
  await asha("POST", `/api/rider/rounds/${id}/confirm`, { config_version });
  let run = await admin("POST", `/api/admin/rounds/${id}/optimize`);
  while (["queued", "running"].includes(run.state)) { await new Promise((r) => setTimeout(r, 400)); run = await admin("GET", `/api/admin/planning-runs/${run.id}`); }
  if (run.state !== "succeeded") throw new Error(JSON.stringify(run));
  await admin("POST", `/api/admin/rounds/${id}/issue`, { plan_version: (await admin("GET", `/api/admin/rounds/${id}/plan`)).version });
  return id;
}

async function open(viewport, id, extra = {}) {
  const page = await (await browser.newContext({ baseURL: base, viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, ...extra })).newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) report.consoleErrors.push(m.text()); });
  await page.goto("/login");
  await page.getByLabel("Username").fill("p2_asha");
  await page.getByLabel("Password").fill(state.passwords.p2_asha);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByTestId("delivery-view").waitFor();
  await page.goto(`/rider?round=${id}`);
  await page.getByTestId("delivery-view").waitFor();
  await page.waitForLoadState("networkidle");
  const shot = async (name, fullPage = false) => {
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small: [...document.querySelectorAll("a[href],button,input:not([type=radio]),select,summary")].filter((e) => e.checkVisibility()).map((e) => ({ e, b: e.getBoundingClientRect() }))
        .filter(({ b }) => b.height < 43.5 || b.width < 43.5).map(({ e, b }) => `${e.tagName} "${(e.textContent || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`),
      main: ["next-navigate", "next-call", "next-completed", "next-unavailable"].flatMap((t) => { const b = document.querySelector(`[data-testid=${t}]`)?.getBoundingClientRect(); return b ? [`${t} ${Math.round(b.height)}px, ends at ${Math.round(b.bottom + scrollY)}`] : []; }) }));
    if (r.over) report.overflow.push(name);
    if (r.small.length) report.smallTargets.push({ name, items: r.small });
    if (/^next-stop/.test(name)) report.mainActions.push({ name, viewport: `${viewport.width}x${viewport.height}`, items: r.main });
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage });
  };
  return { page, shot, tap: (id) => page.getByTestId(id).click(), yes: () => page.getByTestId("next-confirm").getByRole("button", { name: "Yes, delivered" }).click() };
}

const phone = { width: 390, height: 844 };
const a = await round(NORMAL);
{
  const { page, shot, tap, yes } = await open(phone, a);
  const calm = async (said) => { await page.getByTestId("toast").getByText(said, { exact: true }).waitFor(); await page.waitForFunction(() => !document.querySelector("[data-testid=toast]").textContent); };
  await shot("next-stop");
  await tap("next-completed"); await shot("confirm-delivered"); await yes(); await calm("Completed"); await shot("customer-unavailable");
  await tap("next-unavailable"); await page.getByText("Postponed · will return").waitFor(); await shot("postponed-toast"); await calm("Postponed · will return");
  await page.getByText("Full route").click(); await shot("full-route"); await page.getByText("Full route").click();
  await shot("whole-page", true);
  await page.context().setOffline(true); await page.getByText(/^Offline/).waitFor(); await shot("offline");
  await tap("next-unavailable"); await page.getByTestId("next-failed").waitFor(); await shot("offline-save-not-confirmed"); await page.context().setOffline(false);
  await tap("next-completed"); await yes(); await page.getByText("Return stop").waitFor(); await calm("Completed"); await shot("return-stop");
  await tap("next-completed"); await yes(); await page.getByText("Route complete").waitFor(); await calm("Completed"); await shot("route-complete");
  await page.context().close();
}
{
  const { shot, page } = await open(phone, await round(NORMAL, false)); await shot("no-route-yet"); await page.context().close();
}
const long = await round(LONG);
for (const [name, size] of [["next-stop-360x640", { width: 360, height: 640 }], ["next-stop-1280", { width: 1280, height: 800 }]]) {
  const { page, shot } = await open(size, long, size.width > 1000 ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : {});
  // the long customer first, wherever the plan put them
  for (let i = 0; i < 2 && !(await page.getByTestId("next-name").textContent()).startsWith("Venkata"); i++) { await page.getByTestId("next-unavailable").click(); await page.waitForTimeout(3000); }
  await shot(name); await page.context().close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
