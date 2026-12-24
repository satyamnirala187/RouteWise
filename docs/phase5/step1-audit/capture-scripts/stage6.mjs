import { launch, newPage, shot, signIn, loadState } from "./lib.mjs";
const G = "admin", { rid } = loadState();
const browser = await launch();
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin"); await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1200);
  await shot(page, "desktop", G, "22-plan-ready-to-optimize");
  await page.getByRole("button", { name: "Optimize routes" }).click();
  await page.waitForTimeout(500);
  await shot(page, "desktop", G, "23-plan-run-in-progress");
  await page.getByTestId("run-status").and(page.locator('[data-state="succeeded"]')).waitFor({ timeout: 150000 }).catch(() => console.log("no succeeded state seen"));
  await page.waitForTimeout(1500);
  console.log("run:", (await page.getByTestId("run-status").first().innerText().catch(() => "?")).slice(0, 300));
  await shot(page, "desktop", G, "24-plan-route-review");
  await ctx.close();
}
{
  const { ctx, page } = await newPage(browser, "mobile");
  await signIn(page, "audit_admin"); await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, "mobile", G, "24-plan-route-review");
  await ctx.close();
}
await browser.close();
