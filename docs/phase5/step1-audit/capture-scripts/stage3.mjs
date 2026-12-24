// Stage 3: order review & fixes (before/after) at both widths; stop-group suggestion + confirm (desktop).
import { launch, newPage, shot, signIn, Api } from "./lib.mjs";
const G = "admin";
const browser = await launch();
const item = (page, view, name) => view === "mobile"
  ? page.getByTestId("order-card").filter({ hasText: name })
  : page.getByTestId("order-row").filter({ hasText: name });

for (const view of ["mobile", "desktop"]) {   // before-fix captures first (read-only)
  const { ctx, page } = await newPage(browser, view);
  await signIn(page, "audit_admin"); await page.goto("/admin"); await page.waitForTimeout(1000);
  if (view === "mobile") await shot(page, view, G, "11-orders-after-import-blocked");
  await page.getByLabel("Only orders needing a pin").check(); await page.waitForTimeout(300);
  await shot(page, view, G, "12-orders-filter-needs-pin");
  await item(page, view, "Audit Customer 13").getByRole("button", { name: "Edit" }).click();
  await page.getByTestId("order-editor").waitFor(); await page.waitForTimeout(300);
  await shot(page, view, G, "13-order-editor-needs-pin");
  await ctx.close();
}
// Desktop: fix both pins through the UI.
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin"); await page.goto("/admin"); await page.waitForTimeout(1000);
  const fix = async (name, coords) => {
    await item(page, "desktop", name).getByRole("button", { name: "Edit" }).click();
    const ed = page.getByTestId("order-editor");
    await ed.getByLabel(/Set pin manually/).fill(coords);
    await ed.getByRole("button", { name: "Save pin" }).click();
    await ed.getByRole("status").first().waitFor(); await page.waitForTimeout(500);
    return ed;
  };
  await fix("Audit Customer 13", "28.683259, 77.207101");       // identical to Customer 1 → same-pin suggestion
  await shot(page, "desktop", G, "14-order-pin-saved");
  await page.getByRole("button", { name: "Close" }).first().click();
  await fix("Audit Customer 12", "28.698133, 77.2064");         // gtb_nagar public point
  await page.getByRole("button", { name: "Close" }).first().click();
  await page.waitForTimeout(600);
  await shot(page, "desktop", G, "15-orders-all-pinned-same-pin-badge");
  await page.getByTestId("stop-groups").locator("summary").click(); await page.waitForTimeout(300);
  await shot(page, "desktop", G, "16-same-building-panel-suggestion");
  await ctx.close();
}
await browser.close();
const a = await Api.login("audit_admin");
const rounds = await a.get("/api/admin/rounds"); console.log("rounds:", rounds.length, rounds[0]?.id);
