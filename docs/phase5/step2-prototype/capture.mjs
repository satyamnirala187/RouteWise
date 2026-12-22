// Drives the handover UI through the real journey in a browser and compares it with the owner's reference images.
// Usage: node capture.mjs <baseUrl> <handoverDir>   (handoverDir = the unzipped routewise-ui-handover folder)
// Output: screenshots/{admin-1920,admin-1280,admin-390,rider-390,compare}/ and a JSON report on stdout.
import { chromium } from "../../../apps/web/node_modules/playwright/index.mjs";
import { mkdirSync } from "node:fs";
const [base = "http://localhost:5198", ref = "."] = process.argv.slice(2);
const OUT = new URL("./screenshots/", import.meta.url).pathname;
for (const d of ["admin-1920", "admin-1280", "admin-390", "rider-390"]) mkdirSync(`${OUT}${d}`, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [], tokens: {}, focus: {}, drawer: {}, a11y: {} };
const browser = await chromium.launch();
const mock = async (ctx) => ctx.route("**/api/**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: '{"detail":"Not signed in"}' }));
const wire = (page, tag) => { page.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) report.consoleErrors.push(`${tag}: ${m.text()}`); }); page.on("pageerror", (e) => report.consoleErrors.push(`${tag}: ${e.message}`)); };
const check = async (page, tag, minRider = 0) => {
  const touch = page.viewportSize().width < 500;   // phone: 44 px everywhere. Desktop (mouse) accepts the 38 px nav pills from the reference geometry.
  const r = await page.evaluate(([minRider, touch]) => {
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const small = [...document.querySelectorAll("button, a[href], summary, select, input:not([type=checkbox])")].filter((e) => e.offsetParent !== null && !e.closest("[data-testid=proto-strip]"))
      .map((e) => ({ e, b: e.getBoundingClientRect() })).filter(({ b }) => b.width > 0 && (b.height < (touch ? 43.5 : 37.5) || b.width < (touch ? 43.5 : 37.5))).map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    const main = minRider ? [...document.querySelectorAll("[data-testid=next-navigate], [data-testid=next-call], [data-testid=next-completed]")].filter((e) => e.getBoundingClientRect().height < minRider).map((e) => e.textContent) : [];
    return { over, small, main };
  }, [minRider, touch]);
  if (r.over > 1) report.overflow.push(`${tag}: +${r.over}px`);
  for (const s of r.small) report.smallTargets.push(`${tag}: ${s}`);
  for (const m of r.main) report.smallTargets.push(`${tag}: rider action under ${minRider}px: ${m}`);
};
const spa = (page, path) => page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path);

// 1. The real journey at 1280x720 @1.5 (= 1920x1080 frames, same geometry as the references).
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, serviceWorkers: "block" });
  await mock(ctx); const page = await ctx.newPage(); wire(page, "journey");
  const shot = async (name, dir = "admin-1920") => { await page.waitForTimeout(80); await page.screenshot({ path: `${OUT}${dir}/${name}.png` }); };
  await page.goto(`${base}/prototype/login?clean=1`); await shot("01-admin-login"); await check(page, "login");
  await page.getByRole("button", { name: "Log in" }).click(); await page.getByRole("heading", { name: "Prepare the round." }).waitFor();
  await page.getByTestId("primary-action").click(); await page.getByText("6 rows found").waitFor(); await shot("02-admin-prepare-empty-import");
  await page.getByRole("button", { name: "Import 6" }).click(); await page.getByTestId("order-row").first().waitFor(); await shot("03-admin-prepare-orders-fix-needed"); await check(page, "prepare-fix");
  // focus: the drawer takes focus, traps it, Esc closes without saving and focus returns to the trigger
  const trigger = page.getByTestId("primary-action"); await trigger.focus(); await trigger.press("Enter");
  await page.getByRole("heading", { name: "Fix pin" }).waitFor();
  report.drawer.focusInside = await page.evaluate(() => !!document.activeElement?.closest("dialog"));
  // Tab 8 times: focus must stay inside the dialog (or leave to the browser chrome = body); it must never reach the page behind it.
  const stops = []; for (let i = 0; i < 8; i++) { await page.keyboard.press("Tab"); stops.push(await page.evaluate(() => (document.activeElement?.closest("dialog") ? "dialog" : document.activeElement === document.body ? "browser" : `PAGE:${document.activeElement?.tagName}`))); }
  report.drawer.tabStops = stops; report.drawer.focusTrapped = stops.every((x) => !x.startsWith("PAGE:"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(60);
  report.drawer.escClosed = !(await page.getByRole("heading", { name: "Fix pin" }).isVisible().catch(() => false));
  report.drawer.focusReturned = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "primary-action");
  report.drawer.unchangedAfterEsc = (await trigger.textContent()) === "Fix 1 order";
  await trigger.click(); await page.getByRole("application").focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown"); await shot("04-admin-fix-pin-drawer");
  await page.getByRole("button", { name: "Save pin" }).click(); await page.getByRole("button", { name: "Make plan" }).waitFor(); await shot("05-admin-prepare-orders-ready");
  await page.getByRole("button", { name: "Make plan" }).click(); await page.getByRole("button", { name: "Issue routes" }).waitFor(); await shot("06-admin-plan-generated"); await check(page, "prepare-plan");
  await page.getByRole("button", { name: "Issue routes" }).click(); await page.getByRole("button", { name: "Open Live" }).waitFor(); await shot("07-admin-plan-issued");
  // rider journey at phone size (same page, same state)
  await page.setViewportSize({ width: 390, height: 844 });
  await spa(page, "/prototype/rider?clean=1"); await page.getByTestId("next-name").waitFor();
  const rshot = async (name) => { await page.waitForTimeout(80); await page.screenshot({ path: `${OUT}rider-390/${name}.png` }); };
  await rshot("08-rider-next-stop"); await check(page, "rider-next", 56);
  report.a11y.completedButton = await page.getByTestId("next-completed").evaluate((e) => ({ text: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor }));   // want ink on teal: rgb(17, 17, 15) on rgb(23, 188, 146)
  await page.getByTestId("next-completed").click(); await page.waitForTimeout(2800); await rshot("09-rider-customer-unavailable");   // Rahul is now the current stop
  await page.getByTestId("next-unavailable").click(); await page.getByText("Postponed · will return").waitFor(); await rshot("10-rider-postponed-toast");
  report.a11y.toastPolite = await page.evaluate(() => [...document.querySelectorAll("[aria-live=polite]")].some((e) => e.textContent === "Postponed · will return"));
  await page.waitForTimeout(2800); report.a11y.toastDismissed = !(await page.getByText("Postponed · will return").count());
  await page.getByTestId("next-completed").click();                 // Priya
  await page.waitForTimeout(2800); await rshot("11-rider-return-postponed-stop"); await check(page, "rider-return", 56);
  await page.getByTestId("next-completed").click(); await page.getByRole("heading", { name: "Route complete" }).waitFor(); await page.waitForTimeout(2800); await rshot("12-rider-route-complete"); await check(page, "rider-complete");
  // Rohan completes one stop, then Live shows 4 / 6
  await spa(page, "/prototype/rider?clean=1&rider=Rohan"); await page.getByTestId("next-completed").click();
  await page.setViewportSize({ width: 1280, height: 720 }); await spa(page, "/prototype/live?clean=1"); await page.getByRole("heading", { name: "Live round." }).waitFor();
  await shot("13-admin-live-in-progress"); await check(page, "live-progress");
  await page.setViewportSize({ width: 390, height: 844 }); await spa(page, "/prototype/rider?clean=1&rider=Rohan");
  await page.getByTestId("next-completed").click(); await page.getByTestId("next-completed").click();
  await page.setViewportSize({ width: 1280, height: 720 }); await spa(page, "/prototype/live?clean=1"); await page.getByText("Nothing stuck").waitFor(); await shot("14-admin-live-complete");
  await spa(page, "/prototype/history?clean=1"); await page.getByRole("heading", { name: "History." }).waitFor(); await shot("15-admin-history-last-15-rounds"); await check(page, "history");
  await ctx.close();
}

// 2. 16 closing frame is a presentation frame, not an app page: no screenshot (reported).
// 3. Every page at 1280 and 390 (CSS px, DPR 1/2), plus rider states, offline and stale.
const pages = [["prepare-empty", "prepare", "start"], ["prepare-fix", "prepare", "fix"], ["prepare-ready", "prepare", "ready"], ["prepare-plan", "prepare", "plan"], ["prepare-issued", "prepare", "issued"],
  ["live-progress", "live", "progress"], ["live-complete", "live", "complete"], ["live-offline", "live", "stale"], ["history", "history", "start"], ["login", "login", "start"]];
for (const [dir, width, height, dpr] of [["admin-1280", 1280, 800, 1], ["admin-390", 390, 844, 2]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: width < 500, serviceWorkers: "block" });
  await mock(ctx); const page = await ctx.newPage(); wire(page, dir);
  for (const [name, route, state] of pages) {
    await page.goto(`${base}/prototype/${route}?clean=1&state=${state}`); await page.waitForTimeout(120);
    await check(page, `${dir}/${name}`); await page.screenshot({ path: `${OUT}${dir}/${name}.png`, fullPage: true });
  }
  if (width < 500) {   // the drawer and the import sheet on a phone
    await page.goto(`${base}/prototype/prepare?clean=1&state=fix`); await page.getByTestId("primary-action").click(); await page.getByRole("heading", { name: "Fix pin" }).waitFor();
    await check(page, "admin-390/drawer"); await page.screenshot({ path: `${OUT}${dir}/prepare-fix-drawer.png` });
    await page.goto(`${base}/prototype/prepare?clean=1`); await page.getByTestId("primary-action").click(); await page.getByText("6 rows found").waitFor();
    await check(page, "admin-390/import"); await page.screenshot({ path: `${OUT}${dir}/prepare-import-sheet.png` });
  }
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: "block" });
  await mock(ctx); const page = await ctx.newPage(); wire(page, "rider");
  await page.goto(`${base}/prototype/rider?state=issued`); await page.getByTestId("next-name").waitFor();
  await page.getByLabel("Offline").check(); await page.getByTestId("next-completed").click(); await page.waitForTimeout(3000);
  await check(page, "rider-390/offline", 56); await page.screenshot({ path: `${OUT}rider-390/rider-offline-queued.png` });
  await page.getByLabel("Offline").uncheck(); await page.getByTestId("show-banner").check();
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const covered = () => page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const b = document.querySelector('[data-testid="shell-update"]').getBoundingClientRect();
    const last = [...document.querySelectorAll("button, a[href], summary")].filter((e) => !e.closest("[data-testid=shell-update]") && !e.closest("[data-testid=proto-strip]")).pop().getBoundingClientRect();
    return { lastControl: [Math.round(last.top), Math.round(last.bottom)], banner: [Math.round(b.top), Math.round(b.bottom)], covered: last.bottom > b.top };
  });
  report.a11y.bannerWithSpace = await covered(); await page.screenshot({ path: `${OUT}rider-390/rider-update-banner.png` });
  await ctx.close();
}

// 4. Colour tokens as rendered (computed styles) against HANDOVER.md 4.1.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: "block" }); await mock(ctx); const page = await ctx.newPage();
  await page.goto(`${base}/prototype/prepare?clean=1&state=fix`); await page.getByTestId("order-row").first().waitFor();
  const rgb = (h) => { const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
  const got = await page.evaluate(() => {
    const cs = (el, p) => getComputedStyle(el)[p];
    const q = (s) => document.querySelector(s);
    const active = q("aside a[aria-current=page]"), th = q("th"), row = q("[data-testid=order-row] td"), fixRow = [...document.querySelectorAll("[data-testid=order-row]")].find((r) => r.textContent.includes("Fix pin")).querySelector("td");
    return { canvas: cs(q(".rw"), "backgroundColor"), sidebar: cs(q("aside"), "backgroundColor"), sidebarDivider: cs(q("aside"), "borderRightColor"), card: cs(q("section[aria-label]") ?? q("section"), "backgroundColor"),
      activePill: cs(active, "backgroundColor"), activeText: cs(active, "color"), primary: cs(q("[data-testid=primary-action]"), "backgroundColor"), primaryShadow: cs(q("[data-testid=primary-action]"), "boxShadow"),
      highlight: cs(fixRow, "backgroundColor"), rowDivider: cs(row, "borderBottomColor"), muted: cs(th, "color"), ink: cs(q("h1"), "color"), eyebrow: cs(q("header p"), "color"), bodyFont: cs(q(".rw"), "fontFamily").split(",")[0] };
  });
  report.tokens = { got, expected: { canvas: rgb("#faf6ea"), sidebar: rgb("#fbf7ec"), sidebarDivider: rgb("#d8d0be"), card: rgb("#fffbf0"), activePill: rgb("#11110f"), activeText: rgb("#fff8e6"), primary: rgb("#11110f"), highlight: rgb("#fff3c4"), rowDivider: rgb("#eee5cf"), muted: rgb("#57534e"), ink: rgb("#11110f"), eyebrow: rgb("#0f766e") } };
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
