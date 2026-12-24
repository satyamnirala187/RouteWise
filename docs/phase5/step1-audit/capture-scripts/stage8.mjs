import { launch, newPage, shot, signIn, loadState, Api } from "./lib.mjs";
const { rid } = loadState();
const browser = await launch();
// Rider: run the reroute from the last completed stop; viewport (above-the-fold) shots
{
  const { ctx, page } = await newPage(browser, "mobile");
  await signIn(page, "audit_asha"); await page.goto(`/rider?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, "mobile", "rider", "11-viewport-home-after-progress", { fullPage: false });
  await page.getByTestId("reroute-open").click(); await page.waitForTimeout(400);
  await page.getByTestId("reroute-recalculate").scrollIntoViewIfNeeded().catch(()=>{});
  const btn = page.getByRole("button", { name: /From my last completed stop/ });
  await btn.click(); await page.waitForTimeout(300);
  await shot(page, "mobile", "rider", "12-reroute-running", { fullPage: false });
  await page.getByTestId("reroute-last").waitFor({ timeout: 60000 }).catch(() => console.log("no reroute-last"));
  await page.waitForTimeout(1500);
  await page.getByTestId("reroute-last").scrollIntoViewIfNeeded().catch(()=>{});
  await shot(page, "mobile", "rider", "13-reroute-result", { fullPage: false });
  console.log("reroute text:", (await page.getByTestId("reroute-last").innerText().catch(()=>"?")).slice(0,400));
  await ctx.close();
}
// Rider B completes two via API for monitoring; Chitra none.
const bil = await Api.login("audit_chitra");
const dv = await bil.get(`/api/rider/rounds/${rid}/deliveries`);
const first = dv.sequence?.[0] ?? dv.stops?.[0];
console.log("keys:", Object.keys(dv).join(","));
// Admin monitoring captures
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin");
  await page.goto(`/admin?round=${rid}`); await page.waitForTimeout(1200);
  await shot(page, view, "admin", "25-orders-after-rider-progress");
  await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, view, "admin", "26-plan-after-rider-progress-reroute");
  await ctx.close();
}
await browser.close();
