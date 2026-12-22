// M4 evidence: Prepare at 1280 (1280x720 @1.5 = 1920x1080, like the reference images) and 390, in stages (see seed_prepare.py), plus checks.
// Usage: E2E_STATE=<state.json> PY=<python> node capture.mjs <baseUrl> <outDir>      (synthetic data only)
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [], text: {}, layout: {} };
const sizes = { 1280: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, 390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const seed = (stage) => execFileSync(process.env.PY, [path.resolve("seed_prepare.py"), process.env.E2E_STATE, stage], { stdio: "pipe" });
const browser = await chromium.launch();

for (const stage of ["ready", "fix", "plan", "stale", "many"]) {
  seed(stage);
  for (const [w, opts] of Object.entries(sizes)) {
    const ctx = await browser.newContext({ baseURL: base, ...opts });
    const page = await ctx.newPage();
    page.on("console", (m) => { if (m.type() === "error" && !/401/.test(m.text())) report.consoleErrors.push(`${stage} ${w}: ${m.text()}`); });
    await page.goto("/login");
    await page.getByLabel("Username").fill("admin_e2e");
    await page.getByLabel("Password").fill(state.passwords.admin_e2e);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(/\/admin\/prepare$/);
    await page.getByRole("group", { name: "Round summary" }).waitFor();
    await page.waitForLoadState("networkidle");
    const tag = `${stage}-${w}`;
    const check = async (t) => {
      const r = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        small: [...document.querySelectorAll("a[href],button,input,select,textarea")].filter((e) => e.getClientRects().length && !e.closest("dialog:not([open])")).map((e) => ({ e, b: e.getBoundingClientRect() }))
          .filter(({ b }) => b.height < 43.5 || b.width < 43.5).map(({ e, b }) => `${e.tagName} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(b.width)}x${Math.round(b.height)}`) }));
      if (r.over) report.overflow.push(t);
      if (r.small.length) report.smallTargets.push({ tag: t, items: r.small });
    };
    await check(tag);
    report.text[tag] = (await page.evaluate(() => document.querySelector("main").innerText.split("\n").filter(Boolean).slice(0, 40))).join(" | ");
    await page.screenshot({ path: path.join(out, `prepare-${tag}.png`) });
    if (stage === "many") {
      report.layout[tag] = await page.evaluate(() => {
        const rows = document.querySelectorAll("[data-testid=order-row]");
        const box = rows[0].closest("div.overflow-y-auto");
        return { rows: rows.length, tableBoxHeight: Math.round(box.getBoundingClientRect().height), scrolls: box.scrollHeight > box.clientHeight, pageHeight: document.documentElement.scrollHeight };
      });
      await page.screenshot({ path: path.join(out, `prepare-${tag}-full.png`), fullPage: true });
    }
    if (stage === "fix") {
      await page.getByRole("button", { name: "Fix 1 order" }).click();
      await page.getByText("Pin not confirmed").waitFor();
      await check(`${tag}-drawer`);
      await page.screenshot({ path: path.join(out, `prepare-fix-drawer-${w}.png`) });
    }
    if (stage === "plan") {
      for (const [name, file] of [["Round setup", "round-setup"], ["Plan options", "plan-options"], ["Office & riders", "office"]]) {
        await page.getByRole("button", { name, exact: true }).click();
        await page.locator("dialog[open]").waitFor();
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: path.join(out, `prepare-drawer-${file}-${w}.png`) });
        await check(`${tag}-${file}`);
        await page.getByRole("button", { name: "Close", exact: true }).first().click();
      }
      await page.locator("[data-testid=routes] button").first().click();
      await page.getByTestId("order-editor").waitFor();
      await page.screenshot({ path: path.join(out, `prepare-order-drawer-${w}.png`) });
      await check(`${tag}-order`);
    }
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
