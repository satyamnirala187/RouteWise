// M3 evidence: Live at 1280 (1280x720 @1.5 = 1920x1080, like the reference images) and 390, in stages (see seed_live.py), plus checks.
// Usage: E2E_STATE=<state.json> PY=<python> node capture.mjs <baseUrl> <outDir>      (synthetic data only)
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [], stages: {} };
const sizes = { 1280: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, 390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const seed = (stage) => execFileSync(process.env.PY, [path.resolve("seed_live.py"), process.env.E2E_STATE, stage], { stdio: "pipe" });
const browser = await chromium.launch();

for (const stage of ["single", "complete", "attention"]) {
  seed(stage);
  for (const [w, opts] of Object.entries(sizes)) {
    const ctx = await browser.newContext({ baseURL: base, ...opts });
    const page = await ctx.newPage();
    page.on("console", (m) => { if (m.type() === "error" && !/401|net::ERR_FAILED/.test(m.text())) report.consoleErrors.push(`${stage} ${w}: ${m.text()}`); });
    await page.goto("/login");
    await page.getByLabel("Username").fill("admin_e2e");
    await page.getByLabel("Password").fill(state.passwords.admin_e2e);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(/\/admin\/prepare$/);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Live", exact: true }).click();
    await page.getByTestId("live-riders").waitFor();
    await page.waitForLoadState("networkidle");
    const tag = `${stage}-${w}`;
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small: [...document.querySelectorAll("a[href],button,input,select,textarea")].filter((e) => e.getClientRects().length).map((e) => ({ e, b: e.getBoundingClientRect() }))
        .filter(({ b }) => b.height < 43.5 || b.width < 43.5).map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`),
      stats: [...document.querySelectorAll("main p, main span")].length && document.body.innerText.split("\n").filter(Boolean).slice(0, 60) }));
    if (r.over) report.overflow.push(tag);
    if (r.small.length) report.smallTargets.push({ tag, items: r.small });
    (report.stages[stage] ??= {})[w] = { text: r.stats.join(" | ") };
    await page.screenshot({ path: path.join(out, `live-${tag}.png`) });
    if (stage === "single") {   // the network drops: last numbers stay, amber label
      await page.route("**/api/admin/rounds/*/live", (route) => route.abort());
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText(/^Offline · showing/).waitFor();
      await page.screenshot({ path: path.join(out, `live-offline-${w}.png`) });
    }
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
