// Stage 4: group stop (desktop), round setup before/after adding riders (both widths), rider readiness (unconfirmed).
import { launch, newPage, shot, signIn, Api, loadState, saveState } from "./lib.mjs";
const G = "admin";
const browser = await launch();
const a = await Api.login("audit_admin");
const rid = (await a.get("/api/admin/rounds"))[0].id; saveState({ rid });
{ // group as one stop via UI
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin"); await page.goto("/admin"); await page.waitForTimeout(900);
  await page.getByTestId("stop-groups").locator("summary").click();
  await page.getByRole("button", { name: "Group as one stop" }).click(); await page.waitForTimeout(900);
  await shot(page, "desktop", G, "17-same-building-grouped");
  await ctx.close();
}
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto(`/admin/round?round=${rid}`); await page.waitForTimeout(900);
  await shot(page, view, G, "18-round-setup-no-riders");
  if (view === "desktop") {
    const sec = page.getByTestId("add-rider");
    await sec.getByLabel("Rider", { exact: true }).selectOption({ label: "Asha (audit_asha)" });
    await sec.getByRole("button", { name: "Add rider" }).click(); await page.waitForTimeout(800);
  }
  await ctx.close();
}
// Bilal and Chitra via API (same endpoint the form uses)
const riders = await a.get("/api/admin/riders"); const id = Object.fromEntries(riders.map(r => [r.username, r.id]));
await a.send("PUT", `/api/admin/rounds/${rid}/riders/${id.audit_bilal}`, { vehicle: "bike", capacity: 6, start: "warehouse" });
await a.send("PUT", `/api/admin/rounds/${rid}/riders/${id.audit_chitra}`, { vehicle: "scooter", capacity: 6, start: "office" });
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto(`/admin/round?round=${rid}`); await page.waitForTimeout(900);
  await shot(page, view, G, "19-round-setup-riders-unconfirmed");
  await page.goto(`/admin/plan?round=${rid}`); await page.waitForTimeout(1200);
  await shot(page, view, G, "20-plan-blocked-riders-unconfirmed");
  await ctx.close();
}
await browser.close(); console.log("ok", rid);
