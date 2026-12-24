import { launch, newPage, shot, signIn, loadState, Api } from "./lib.mjs";
const { rid } = loadState();
const browser = await launch();
// 1) Route issue: admin moves a pinned order after planning -> plan out of date
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin"); await page.goto(`/admin?round=${rid}`); await page.waitForTimeout(1200);
  const row = page.getByTestId("order-row").filter({ hasText: "Audit Customer 5" });
  await row.getByRole("button", { name: "Edit" }).click();
  const ed = page.getByTestId("order-editor");
  await ed.getByLabel(/Set pin manually/).fill("28.690037, 77.206451");
  await ed.getByRole("button", { name: "Save pin" }).click(); await page.waitForTimeout(1200);
  await ctx.close();
}
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, view, "admin", "27-plan-out-of-date-issue");
  await ctx.close();
}
{ // rider's view of the out-of-date plan (viewport)
  const { ctx, page } = await newPage(browser, "mobile");
  await signIn(page, "audit_chitra"); await page.goto(`/rider?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, "mobile", "rider", "14-viewport-plan-out-of-date", { fullPage: false });
  // 2) Offline behaviour of CURRENT main: loaded app, then the network goes away
  await ctx.setOffline(true);
  await page.getByRole("button", { name: "Refresh" }).click(); await page.waitForTimeout(1500);
  await shot(page, "mobile", "rider", "15-offline-refresh-current-main", { fullPage: false });
  const first = await page.getByTestId("rider-order").first().innerText().catch(()=>"");
  const code = first.match(/RW-\d+/)?.[0];
  await page.getByRole("button", { name: `Postpone: ${code}`, exact: true }).first().click().catch(e=>console.log("postpone click:", String(e).slice(0,80)));
  await page.waitForTimeout(1800);
  await shot(page, "mobile", "rider", "16-offline-postpone-attempt-current-main", { fullPage: false });
  console.log("alerts:", (await page.getByRole("alert").allInnerTexts()).join(" | ").slice(0,400));
  await page.reload().catch(e => console.log("offline reload:", String(e).slice(0,100)));
  await ctx.close();
}
// 3) End state: everything delivered -> is there any round close / summary?
const riders = ["audit_asha", "audit_bilal", "audit_chitra"];
for (const u of riders) {
  const r = await Api.login(u);
  for (let i = 0; i < 20; i++) {
    const dv = await r.get(`/api/rider/rounds/${rid}/deliveries`);
    const items = [...(dv.sequence ?? []).flatMap(s => s.orders ?? [s]), ...(dv.unsequenced ?? []), ...(dv.postponed ?? [])].filter(o => o.id);
    if (!items.length) break;
    const o = items[0];
    if (o.status === "Postponed") await r.send("POST", `/api/rider/orders/${o.id}/status`, { status: "Pending", expected_version: o.version });
    const dv2 = await r.get(`/api/rider/rounds/${rid}/deliveries`);
    const all = [...(dv2.sequence ?? []).flatMap(s => s.orders ?? [s]), ...(dv2.unsequenced ?? []), ...(dv2.postponed ?? [])].filter(x => x.id);
    const t = all.find(x => x.id === o.id); if (!t) continue;
    await r.send("POST", `/api/rider/orders/${t.id}/status`, { status: "Completed", expected_version: t.version });
  }
}
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto(`/admin?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, view, "admin", "28-orders-all-delivered-no-close-action");
  await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1500);
  await shot(page, view, "admin", "29-plan-all-delivered");
  await ctx.close();
}
await browser.close(); console.log("done");
