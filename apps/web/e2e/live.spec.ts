import { expect, test } from "@playwright/test";
import { signIn } from "./phase2-helpers";

// M3: Live in the real app, on whatever the e2e database's newest round is (synthetic orders, none completed by this spec).
test("an admin sees Live for the newest round, and a failed refresh keeps the last numbers with an offline label", async ({ page }) => {
  await signIn(page, "admin_e2e");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Live", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/live$/);
  await expect(page.getByRole("heading", { level: 1, name: "Live round." })).toBeVisible();
  await expect(page.getByText(/^Updated \d\d:\d\d · Auto-refresh on$/)).toBeVisible();
  const completed = page.getByText("Completed", { exact: true }).locator("xpath=following-sibling::p");
  const shown = await completed.textContent();
  expect(shown).toMatch(/^\d+ \/ \d+$/);
  await expect(page.getByRole("heading", { name: "Riders" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();

  await page.route("**/api/admin/rounds/*/live", (route) => route.abort());   // the network drops
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText(/^Offline · showing \d\d:\d\d$/)).toBeVisible();
  await expect(completed).toHaveText(shown!);                                   // last good numbers stay
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.unroute("**/api/admin/rounds/*/live");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText(/^Updated \d\d:\d\d · Auto-refresh on$/)).toBeVisible();
});
