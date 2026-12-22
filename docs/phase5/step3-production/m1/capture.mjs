// M1 evidence: login and the admin shell at 1280 (1280x720 @1.5 = 1920x1080 frames, like the reference images) and 390.
// Usage: E2E_STATE=<state.json> node capture.mjs <baseUrl> <outDir>      (the e2e app serving the built web app; synthetic data only)
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [], focus: {}, colours: {} };

const sizes = { desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const browser = await chromium.launch();

async function check(page, tag) {
  const r = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    const small = [...document.querySelectorAll("a[href],button,input,select,textarea,summary")]
      .filter((e) => getComputedStyle(e).visibility !== "hidden" && e.getClientRects().length)
      .map((e) => ({ e, b: e.getBoundingClientRect() })).filter(({ b }) => b.width > 0 && (b.height < 43.5 || b.width < 43.5) && !(b.width < 43.5 && e_isDesktopNav(b)))
      .map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    function e_isDesktopNav() { return false; }
    return { over, small };
  });
  if (r.over) report.overflow.push(tag);
  if (r.small.length) report.smallTargets.push({ tag, items: r.small });
}

for (const [name, ctxOpts] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ baseURL: base, ...ctxOpts });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) report.consoleErrors.push(`${name}: ${m.text()}`); });
  const w = name === "desktop" ? 1280 : 390;

  await page.goto("/login");
  await page.getByRole("button", { name: "Log in" }).waitFor();
  await page.screenshot({ path: path.join(out, `login-${w}.png`) });
  await check(page, `login-${w}`);

  // The error state, then the real sign-in.
  await page.getByLabel("Username").fill(state.admin_username ?? "admin_e2e");
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("alert").waitFor();
  await page.screenshot({ path: path.join(out, `login-error-${w}.png`) });
  await page.getByLabel("Password").fill(state.passwords[state.admin_username ?? "admin_e2e"]);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/admin\/prepare$/);

  if (name === "desktop") {   // keyboard focus is visible on a nav pill and on the first page control
    await page.keyboard.press("Tab");
    report.focus.desktop = await page.evaluate(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { el: e.textContent.trim().slice(0, 20), outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`, offset: cs.outlineOffset }; });
    await page.screenshot({ path: path.join(out, `focus-${w}.png`), clip: { x: 0, y: 0, width: 300, height: 400 } });
  }
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: path.join(out, `prepare-${w}.png`) });
  await check(page, `prepare-${w}`);
  if (name === "desktop") {
    report.colours = await page.evaluate(() => {
      const cs = (sel, p) => getComputedStyle(document.querySelector(sel))[p];
      return { canvas: cs(".rw", "backgroundColor"), sidebar: cs("header", "backgroundColor"), activePill: cs('nav[aria-label="Main"] a[aria-current="page"]', "backgroundColor"), activeText: cs('nav[aria-label="Main"] a[aria-current="page"]', "color"), inactiveText: cs('nav[aria-label="Main"] a:not([aria-current])', "color") };
    });
  }
  for (const p of ["live", "history"]) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: p === "live" ? "Live" : "History", exact: true }).click();
    await page.waitForURL(new RegExp(`/admin/${p}`));
    await page.screenshot({ path: path.join(out, `${p}-${w}.png`) });
    await check(page, `${p}-${w}`);
  }
  // Log out returns to the login page.
  await page.getByRole("button", { name: "Log out" }).first().isVisible() || null;
  await page.getByRole("button", { name: "Log out" }).and(page.locator(":visible")).first().click();
  await page.waitForURL(/\/login$/);
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
