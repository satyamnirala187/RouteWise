import { launch, newPage, shot, signIn, saveState, sleep } from "./lib.mjs";
const G = "admin", SPD = "/private/tmp/claude-501/s/948991104903/scratchpad/audit";
const browser = await launch();

// Mobile: import page with the errors preview (read-only), then discard.
{
  const { ctx, page } = await newPage(browser, "mobile");
  await signIn(page, "audit_admin");
  await page.goto("/admin/import"); await page.waitForTimeout(400);
  await shot(page, "mobile", G, "08-import-empty");
  await page.getByLabel("Excel file").setInputFiles(`${SPD}/audit-orders.xlsx`);
  await page.getByRole("button", { name: "Upload and preview" }).click();
  await page.getByTestId("preview").waitFor(); await page.waitForTimeout(400);
  await shot(page, "mobile", G, "09-import-preview-errors");
  await page.getByRole("button", { name: "Discard" }).click(); await page.waitForTimeout(600);
  await shot(page, "mobile", G, "09b-import-after-discard");
  await ctx.close();
}
// Desktop: upload the corrected workbook, save.
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin");
  await page.goto("/admin/import"); await page.waitForTimeout(400);
  await page.getByLabel("Excel file").setInputFiles(`${SPD}/audit-orders-fixed.xlsx`);
  await page.getByRole("button", { name: "Upload and preview" }).click();
  await page.getByTestId("preview").waitFor(); await page.waitForTimeout(400);
  await shot(page, "desktop", G, "10-import-preview-warnings-only");
  await page.getByRole("button", { name: /^Save \d+ orders/ }).click();
  await page.waitForURL(/\/admin(\?.*)?$/); await page.waitForTimeout(1200);
  await shot(page, "desktop", G, "11-orders-after-import-blocked");
  saveState({ roundUrl: page.url() });
  console.log("after import url:", page.url());
  await ctx.close();
}
await browser.close();
