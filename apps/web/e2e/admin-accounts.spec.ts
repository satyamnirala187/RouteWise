// Admin accounts in the portal on the real API: a temporary password opens nothing but its replacement. Deactivating the last admin is
// tested in test_admin_accounts.py only: here it would sign out every other test if it ever went wrong.
import { expect, test } from "@playwright/test";
import { expectNoBrowserStorage, expectNoHorizontalOverflow, newPage, signIn } from "./phase2-helpers";

const TEMP = "temporary-Secret-1", OWN = "my-own-Secret-22";

test("an admin adds another, who must choose a password first; then a reset and a deactivation sign them out", async ({ page, browser }) => {
  const username = `admin_${test.info().project.name}`;
  await signIn(page, "admin_e2e");
  await page.getByRole("button", { name: "Office & riders" }).click();
  const card = page.getByRole("dialog", { name: "Office & riders" }).getByRole("region", { name: "Admins" });
  await card.getByRole("button", { name: "Add admin" }).click();
  await card.getByLabel("Username").fill(username);
  await card.getByLabel("Temporary password", { exact: true }).fill(TEMP);
  await card.getByRole("button", { name: "Add admin" }).click();
  await expect(card.getByText(`${username} added.`)).toBeVisible();
  const row = card.getByTestId("admin-account").filter({ hasText: username });
  await expect(row).toContainText("Temporary password");

  const other = await newPage(browser);
  const logIn = async (password: string) => {
    await other.goto("/login");
    await other.getByLabel("Username").fill(username);
    await other.getByLabel("Password").fill(password);
    await other.getByRole("button", { name: "Log in" }).click();
  };
  await logIn(TEMP);
  await expect(other.getByRole("heading", { name: "Choose your password" })).toBeVisible();
  await other.goto("/admin/live");
  await expect(other.getByRole("heading", { name: "Choose your password" })).toBeVisible();   // no address gets past it
  await expectNoHorizontalOverflow(other);
  await other.getByLabel("New password").fill(TEMP);
  await other.getByRole("button", { name: "Save password" }).click();
  await expect(other.getByRole("alert")).toHaveText("Choose a password other than the temporary one");
  await other.getByLabel("New password").fill(OWN);
  await other.getByRole("button", { name: "Save password" }).click();
  await expect(other.getByRole("button", { name: "Log out" })).toBeVisible();

  await row.getByRole("button", { name: `Edit ${username}` }).click();
  await row.getByLabel("Temporary password", { exact: true }).fill(`${TEMP}-again`);
  await row.getByRole("button", { name: "Reset password" }).click();
  await expect(card.getByText(`Temporary password set. ${username} is signed out.`)).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/login$/);

  await row.getByRole("button", { name: "Deactivate" }).click();
  await row.getByRole("button", { name: "Yes, deactivate" }).click();
  await expect(row).toContainText("Deactivated");
  await logIn(`${TEMP}-again`);
  await expect(other.getByRole("alert")).toHaveText("Wrong username or password");
  await expectNoHorizontalOverflow(page);
  await expectNoBrowserStorage(page);
});
