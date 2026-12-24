import { launch, newPage, shot, signIn, loadState } from "./lib.mjs";
const { rid } = loadState();
const browser = await launch();
const { ctx, page } = await newPage(browser, "mobile");
await signIn(page, "audit_admin");
for (const [name, url] of [["orders", `/admin?round=${rid}`], ["round", `/admin/round?round=${rid}`], ["plan", `/admin/plan?round=${rid}`], ["import", "/admin/import"], ["settings", "/admin/settings"]]) {
  await page.goto(url); await page.waitForTimeout(900);
  const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    header: Math.round(document.querySelector("header").getBoundingClientRect().height),
    small: [...document.querySelectorAll("button,a,input:not([type=hidden]),select")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 40) && getComputedStyle(e).visibility !== "hidden"; }).length }));
  console.log(name, JSON.stringify(m));
  if (name === "settings") await shot(page, "mobile", "admin", "07-office-riders-after");
}
await ctx.close();
const r = await newPage(browser, "mobile");
await signIn(r.page, "audit_asha"); await r.page.goto(`/rider?round=${rid}`); await r.page.waitForTimeout(1200);
console.log("rider", JSON.stringify(await r.page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  header: Math.round(document.querySelector("header").getBoundingClientRect().height),
  firstStopY: Math.round(document.querySelector('[data-testid="rider-stop"],[data-testid="rider-order"]')?.getBoundingClientRect().top + scrollY) }))));
await browser.close();
