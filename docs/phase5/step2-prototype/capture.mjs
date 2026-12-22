// Browser smoke check + screenshots for the Step 2A prototype. Usage: node capture.mjs <baseUrl> <outDir>
// Mocks /api/** (signed out) so the prototype is exercised with no backend. Playwright comes from apps/web/node_modules.
import { chromium } from "../../../apps/web/node_modules/playwright/index.mjs";
const [base = "http://127.0.0.1:5198", out = "screenshots"] = process.argv.slice(2);
const SIZES = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844 } };
const SHOTS = [
  ["overview", "overview", "attention"], ["orders", "orders", "attention"], ["riders", "riders", "attention"], ["plan", "plan", "plan_ready"], ["live", "live", "issued"],
  ["plan-out-of-date", "plan", "out_of_date"], ["live-stale", "live", "offline"], ["overview-ready", "overview", "ready"], ["orders-ready", "orders", "ready"],
];
const report = { overflow: [], smallTargets: [], consoleErrors: [], banner: null };
const browser = await chromium.launch();
for (const [size, viewport] of Object.entries(SIZES)) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block", hasTouch: size === "mobile" });
  await ctx.route("**/api/**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: '{"detail":"Not signed in"}' }));
  const page = await ctx.newPage();
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '[data-testid=toast]{display:none!important}'; document.head.append(st); }));   // the transient confirmation toast would sit in the screenshots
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
  // collapsed list opened, order drawer, More menu, deactivate confirmation
  await page.goto(`${base}/prototype/orders`);
  await page.getByText(/All orders \(/).click();
  await page.getByRole("button", { name: "Edit RW-2001" }).waitFor();
  await check("orders-list-open"); await page.screenshot({ path: `${out}/orders-list-open-${size}.png`, fullPage: true });
  await page.getByRole("button", { name: "Edit RW-2001" }).click();
  await page.getByRole("heading", { name: "Edit RW-2001" }).waitFor();
  await check("order-drawer"); await page.screenshot({ path: `${out}/orders-edit-drawer-${size}.png` });
  await page.keyboard.press("Escape");
  await page.goto(`${base}/prototype/riders`);
  await page.getByRole("button", { name: "More actions for Asha" }).click();
  await check("riders-more-menu"); await page.screenshot({ path: `${out}/riders-more-menu-${size}.png` });
  await page.getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("heading", { name: "Deactivate Asha?" }).waitFor();
  await check("deactivate-dialog"); await page.screenshot({ path: `${out}/riders-deactivate-confirm-${size}.png` });
  // rider sample
  await page.goto(`${base}/prototype/rider`);
  await page.getByTestId("next-customer").waitFor();
  await check("rider");
  await page.screenshot({ path: `${out}/rider-sample-${size}.png`, fullPage: true });
  await page.getByLabel("Offline").check();
  await page.screenshot({ path: `${out}/rider-sample-offline-${size}.png` });
  await page.getByLabel("Offline").uncheck();
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  await check("rider-route-open");
  await page.screenshot({ path: `${out}/rider-sample-route-open-${size}.png`, fullPage: true });
  if (size === "mobile") {
    // update banner: the last control on the page must stay above the banner at scroll end
    await page.getByTestId("show-banner").check();
    const covered = () => page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      const b = document.querySelector('[data-testid="shell-update"]').getBoundingClientRect();
      const ctl = [...document.querySelectorAll("main button, main a[href], main summary")].filter((e) => !e.closest("[data-testid=shell-update]")).pop();   // the page's last control (route is open: a long page)
      const last = ctl.getBoundingClientRect();
      return { lastControl: { top: Math.round(last.top), bottom: Math.round(last.bottom) }, banner: { top: Math.round(b.top), bottom: Math.round(b.bottom) }, covered: last.bottom > b.top };
    });
    report.banner = { withReservedSpace: await covered() };
    await page.screenshot({ path: `${out}/rider-sample-update-banner-reserved-space-${size}.png` });
    await page.getByTestId("rider-body").evaluate((e) => { e.style.paddingBottom = "0"; });   // no reserved space
    report.banner.withoutReservedSpace = await covered();
    await page.screenshot({ path: `${out}/rider-sample-update-banner-no-reserved-space-${size}.png` });
  }
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
