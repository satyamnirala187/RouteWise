// Browser smoke check + screenshots for the Step 2A prototype. Usage: node capture.mjs <baseUrl> <outDir>
// Mocks /api/** (signed out) so the prototype is exercised with no backend. Playwright comes from apps/web/node_modules.
import { chromium } from "../../../apps/web/node_modules/playwright/index.mjs";
const [base = "http://127.0.0.1:5198", out = "screenshots"] = process.argv.slice(2);
const SIZES = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844 } };
const SHOTS = [
  ["overview", "overview", "attention"], ["orders", "orders", "attention"], ["riders", "riders", "attention"], ["plan", "plan", "plan_ready"], ["live", "live", "issued"],
  ["plan-out-of-date", "plan", "out_of_date"], ["live-stale", "live", "offline"], ["overview-ready", "overview", "ready"],
];
const report = { overflow: [], smallTargets: [], consoleErrors: [], banner: null };
const browser = await chromium.launch();
for (const [size, viewport] of Object.entries(SIZES)) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block", hasTouch: size === "mobile" });
  await ctx.route("**/api/**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: '{"detail":"Not signed in"}' }));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") report.consoleErrors.push(`${size}: ${m.text()}`); });
  page.on("pageerror", (e) => report.consoleErrors.push(`${size}: ${e.message}`));
  const check = async (label) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (o > 1) report.overflow.push(`${size} ${label}: +${o}px`);
    if (size === "mobile") {
      const small = await page.evaluate(() => [...document.querySelectorAll("button, a[href], select, input:not([type=checkbox]), summary")]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5 && !e.closest("[hidden],.sr-only") && getComputedStyle(e).visibility !== "hidden"; })
        .map((e) => `${e.tagName.toLowerCase()} "${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 30)}" ${Math.round(e.getBoundingClientRect().height)}px`));
      for (const s of small) report.smallTargets.push(`${label}: ${s}`);
    }
  };
  for (const [name, tab, scenario] of SHOTS) {
    await page.goto(`${base}/prototype/${tab}`);
    await page.getByLabel("Prototype scenario").selectOption(scenario);
    await page.getByRole("heading", { level: 1, name: new RegExp(`^${tab}$`, "i") }).waitFor();
    await check(name);
    await page.screenshot({ path: `${out}/${name}-${size}.png`, fullPage: true });
  }
  // dialogs: order drawer and deactivate confirmation
  await page.goto(`${base}/prototype/orders`);
  await page.getByRole("button", { name: "Edit RW-2001" }).click();
  await page.getByRole("heading", { name: "Edit RW-2001" }).waitFor();
  await check("order-drawer"); await page.screenshot({ path: `${out}/orders-edit-drawer-${size}.png` });
  await page.keyboard.press("Escape");
  await page.goto(`${base}/prototype/riders`);
  await page.getByRole("button", { name: "Deactivate Asha" }).click();
  await page.getByRole("heading", { name: "Deactivate Asha?" }).waitFor();
  await check("deactivate-dialog"); await page.screenshot({ path: `${out}/riders-deactivate-confirm-${size}.png` });
  // rider sample, banner shown
  await page.goto(`${base}/prototype/rider`);
  await page.getByRole("heading", { name: "Rider screen sample" }).waitFor();
  await check("rider");
  await page.screenshot({ path: `${out}/rider-sample-${size}.png`, fullPage: true });
  if (size === "mobile") {
    await page.getByTestId("show-banner").check();
    await page.getByTestId("hide-completed").check();   // worst case: the last card carries action buttons
    const covered = () => page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      const b = document.querySelector('[data-testid="shell-update"]').getBoundingClientRect();
      return [...document.querySelectorAll("[data-testid=delivery-view] button, [data-testid=delivery-view] a[href]")]
        .map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.height > 0 && r.bottom > b.top && r.top < b.bottom)
        .map(({ e, r }) => `${(e.textContent || "").trim().slice(0, 24)} (${Math.round(r.top)}-${Math.round(r.bottom)} vs banner ${Math.round(b.top)}-${Math.round(b.bottom)})`);
    });
    const reserved = await covered();
    await page.screenshot({ path: `${out}/rider-sample-update-banner-reserved-space-${size}.png` });
    await page.getByTestId("rider-body").evaluate((e) => { e.style.paddingBottom = "0"; });   // production today: no reserved space
    const bare = await covered();
    report.banner = { overlapWithReservedSpace: reserved, overlapAsProductionToday: bare };
    await page.screenshot({ path: `${out}/rider-sample-update-banner-production-today-${size}.png` });
  }
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
