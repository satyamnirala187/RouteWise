// Stage 5: rider (mobile) sign-in, destination, confirmation. Asha via UI, Bilal/Chitra via API.
import { launch, newPage, shot, signIn, Api, loadState } from "./lib.mjs";
const G = "rider", { rid } = loadState();
const browser = await launch();
{
  const { ctx, page } = await newPage(browser, "mobile");
  await page.goto("/login"); await shot(page, "mobile", G, "01-signin");
  await signIn(page, "audit_asha"); await page.waitForTimeout(1200);
  await shot(page, "mobile", G, "02-home-destination-not-chosen");
  const card = page.getByTestId("destination-card");
  await card.getByText("Last stop", { exact: false }).first().click();
  await card.getByRole("button", { name: "Save destination" }).click(); await page.waitForTimeout(900);
  await shot(page, "mobile", G, "03-destination-saved-not-confirmed");
  await card.getByRole("button", { name: "Confirm this setup" }).click(); await page.waitForTimeout(900);
  await shot(page, "mobile", G, "04-destination-confirmed-no-plan-yet");
  await ctx.close();
}
for (const [u, kind] of [["audit_bilal", "office"]]) {
  const r = await Api.login(u);
  await r.send("PUT", `/api/rider/rounds/${rid}/destination`, { kind });
  const s = await r.get(`/api/rider/rounds/${rid}`);
  await r.send("POST", `/api/rider/rounds/${rid}/confirm`, { config_version: s.config_version });
}
// admin view: 2 of 3 confirmed
for (const view of ["desktop", "mobile"]) {
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto(`/admin/round?round=${rid}`); await page.waitForTimeout(900);
  await shot(page, view, "admin", "21-round-setup-partly-confirmed");
  await ctx.close();
}
// Chitra: home destination, confirmed via API
{ const r = await Api.login("audit_chitra");
  await r.send("PUT", `/api/rider/rounds/${rid}/destination`, { kind: "home", lat: 28.702714, lng: 77.193991 });
  const s = await r.get(`/api/rider/rounds/${rid}`);
  await r.send("POST", `/api/rider/rounds/${rid}/confirm`, { config_version: s.config_version }); }
await browser.close(); console.log("ok");
