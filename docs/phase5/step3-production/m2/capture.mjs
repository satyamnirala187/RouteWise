// M2 evidence: History at 1280 (1280x720 @1.5 = 1920x1080, like the reference image) and 390, plus checks.
// Usage: E2E_STATE=<state.json> node capture.mjs <baseUrl> <outDir>      (synthetic data from seed_history.py)
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { ax1280: null, ax390: null, overflow: [], smallTargets: [], consoleErrors: [], rounds: null, search: null, colours: null };
const sizes = { 1280: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, 390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const browser = await chromium.launch();
for (const [w, opts] of Object.entries(sizes)) {
  const ctx = await browser.newContext({ baseURL: base, ...opts });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) report.consoleErrors.push(`${w}: ${m.text()}`); });
  await page.goto("/login");
  await page.getByLabel("Username").fill("admin_e2e");
  await page.getByLabel("Password").fill(state.passwords.admin_e2e);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/\/admin\/prepare$/);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "History", exact: true }).click();
  await page.getByTestId("deliveries").waitFor();
  await page.waitForLoadState("networkidle");
  const check = async (tag) => {
    const r = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small: [...document.querySelectorAll("a[href],button,input,select,textarea")].filter((e) => e.getClientRects().length).map((e) => ({ e, b: e.getBoundingClientRect() }))
        .filter(({ b }) => b.height < 43.5 || b.width < 43.5).map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`) }));
    if (r.over) report.overflow.push(tag);
    if (r.small.length) report.smallTargets.push({ tag, items: r.small });
  };
  // What Chrome exposes to assistive technology for the deliveries table (display:grid on a row can drop its table semantics).
  const cdp = await ctx.newCDPSession(page);
  const { nodes } = await cdp.send("Accessibility.getFullAXTree");
  const roleCount = (r) => nodes.filter((n) => n.role?.value === r && !n.ignored).length;
  report[`ax${w}`] = { table: roleCount("table"), row: roleCount("row"), cell: roleCount("cell"), columnheader: roleCount("columnheader") };
  await page.screenshot({ path: path.join(out, `history-${w}.png`) });
  await check(`history-${w}`);
  if (w === "1280") {
    report.rounds = await page.getByTestId("rounds").getByRole("button").evaluateAll((els) => els.map((e) => e.innerText.replace(/\n/g, " | ")));
    report.colours = await page.evaluate(() => { const cs = (el) => getComputedStyle(el); const sel = document.querySelector('[aria-pressed="true"]'); return { selectedFill: cs(sel).backgroundColor, selectedBorder: cs(sel).borderTopColor, search: cs(document.querySelector('input[type=search]')).borderTopColor }; });
  }
  await page.getByTestId("rounds").getByRole("button").nth(2).click();   // "Yesterday · Evening" (21 orders, 19 completed)
  await page.getByText("19 / 21 completed").waitFor();
  await page.screenshot({ path: path.join(out, `history-round3-${w}.png`) });
  const search = page.getByRole("searchbox", { name: "Search customer, rider or date" });
  await search.fill("rohan");
  await page.waitForResponse((r) => r.url().includes("/deliveries?q=rohan"));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `history-search-rohan-${w}.png`) });
  if (w === "1280") report.search = { rohanRounds: await page.getByTestId("rounds").getByRole("button").count(), riders: [...new Set(await page.getByTestId("deliveries").locator("tbody tr td:nth-child(3)").allInnerTexts())].map((s) => s.replace("Rider: ", "")) };
  await check(`history-search-${w}`);
  await search.fill("zzz");
  await page.getByText("No rounds match.").waitFor();
  await page.screenshot({ path: path.join(out, `history-nomatch-${w}.png`) });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
