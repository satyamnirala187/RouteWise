// M5 evidence: import, plan and issue on Prepare at 1280 (1280x720 @1.5, like the reference images) and 390, plus checks. The page itself imports,
// plans on the real local Valhalla tiles (ROUTEWISE_E2E_LIVE=1 server) and issues; customers are synthetic (seed_m5.py).
// Usage: E2E_STATE=<state.json> PY=<python> node capture.mjs <baseUrl> <outDir>
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
const HOLD = state.phase2.hold_file, books = mkdtempSync(path.join(os.tmpdir(), "m5-"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [] };
const sizes = { 1280: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, 390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const seed = (stage) => execFileSync(process.env.PY, [path.resolve(import.meta.dirname, "seed_m5.py"), process.env.E2E_STATE, stage, books], { stdio: "pipe" });
const browser = await chromium.launch();

for (const [w, opts] of Object.entries(sizes)) {
  seed("empty");
  const page = await (await browser.newContext({ baseURL: base, ...opts })).newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/401|409/.test(m.text())) report.consoleErrors.push(`${w}: ${m.text()}`); });
  const shot = async (name) => {
    await page.waitForLoadState("networkidle");
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small: [...document.querySelectorAll("a[href],button,input,select,textarea")].filter((e) => e.getClientRects().length && !e.closest("dialog:not([open])")).map((e) => ({ e, b: e.getBoundingClientRect() }))
        .filter(({ b }) => b.height < 43.5 || b.width < 43.5).map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`) }));
    if (r.over) report.overflow.push(`${name}-${w}`);
    if (r.small.length) report.smallTargets.push({ tag: `${name}-${w}`, items: r.small });
    await page.screenshot({ path: path.join(out, `${name}-${w}.png`) });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const choose = (book) => page.getByLabel("Excel file").setInputFiles(path.join(books, book, "customers-today.xlsx"));
  const imported = async (label) => { const old = page.url(); await button(label).click(); await page.waitForURL((u) => String(u) !== old); await page.getByTestId("import-sheet").waitFor({ state: "detached" }); };

  await page.goto("/login");
  await page.getByLabel("Username").fill("admin_e2e");
  await page.getByLabel("Password").fill(state.passwords.admin_e2e);
  await button("Log in").click();
  await page.getByRole("heading", { name: "No round yet" }).waitFor();
  await shot("empty");

  // partial import: explicit choice, fix queue, one row fixed
  await choose("partial"); await button("Import 7, skip 1").waitFor(); await shot("import-partial");
  await imported("Import 7, skip 1"); await page.getByTestId("skipped-rows").waitFor(); await shot("fix-queue");
  await button("Fix row 8").click(); await page.getByLabel("Product").waitFor(); await shot("fix-row-drawer"); await button("Close").first().click();

  // a pin far from a road: the plan waits for the admin
  await choose("far"); await button("Import 6").waitFor(); await imported("Import 6"); seed("riders"); await page.reload();
  await button("Make plan").click(); await page.getByTestId("far-pins").waitFor(); await shot("far-pin"); await button("Close").first().click();

  // the reference round: import, plan states, issue
  await choose("valid"); await button("Import 6").waitFor(); await shot("import");
  await imported("Import 6"); seed("riders"); await page.reload(); await button("Make plan").waitFor(); await shot("ready");
  seed("failed"); await page.reload(); await page.getByTestId("plan-problem").waitFor(); await shot("run-failed");
  writeFileSync(HOLD, ""); await button("Make plan").click(); await button("Planning…").waitFor(); await shot("run-running");
  // the round changes under the held run, so the server refuses its result: "stale"
  await page.evaluate(async () => {
    const s = await (await fetch("/api/auth/session")).json(), rid = new URL(location.href).searchParams.get("round");
    const id = rid ?? (await (await fetch("/api/admin/rounds")).json())[0].id;
    for (const mode of ["equal", "smart"]) await fetch(`/api/admin/rounds/${id}/mode`, { method: "PUT", headers: { "Content-Type": "application/json", "X-CSRF-Token": s.csrf_token }, body: JSON.stringify({ mode }) });
  });
  rmSync(HOLD); await page.getByText("Round changed during planning").waitFor({ timeout: 60_000 }); await shot("run-stale");
  await button("Make plan").click(); await button("Issue routes").waitFor({ timeout: 90_000 }); await shot("plan-ready");
  await button("Issue routes").click(); await page.getByRole("link", { name: "Open Live" }).waitFor(); await shot("issued");
  await page.context().close();
}
await browser.close();
rmSync(books, { recursive: true });
console.log(JSON.stringify(report, null, 1));
