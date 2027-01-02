// Rider accounts in the admin portal (M7) on the real API: the rider's own browser shows what each change does to them.
import { expect, test } from "@playwright/test";
import { Api, ensureDepots, expectNoBrowserStorage, expectNoHorizontalOverflow, importRound, newPage, signIn } from "./phase2-helpers";

const PW = "first-Rider-secret-1", NEW_PW = "second-Rider-secret-2";

test("admin creates a rider, sets a new password, deactivates and reactivates them", async ({ page, browser }) => {
  const username = `m7_${test.info().project.name}`;
  await signIn(page, "admin_e2e");
  const admin = await Api.of(page);
  await ensureDepots(admin);
  const rid = await importRound(admin);
  await page.goto(`/admin/prepare?round=${rid}`);
  await page.getByRole("button", { name: "Office & riders" }).click();
  const drawer = page.getByRole("dialog", { name: "Office & riders" });

  await drawer.getByRole("button", { name: "Add rider" }).click();
  const form = drawer.getByRole("form", { name: "Add rider" });
  await form.getByLabel("Name", { exact: true }).fill("Meera");
  await form.getByLabel("Default vehicle").selectOption("bike");
  await form.getByLabel("Delivers only from").selectOption("A");
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill("too short");
  await form.getByRole("button", { name: "Add rider" }).click();
  await expect(form).toBeVisible();   // the browser refuses fewer than 12 characters
  await form.getByLabel("Password", { exact: true }).fill(PW);
  await form.getByRole("button", { name: "Add rider" }).click();
  await expect(drawer.getByText("Meera added.")).toBeVisible();
  const row = drawer.getByTestId("rider-profile").filter({ hasText: username });
  await expect(row).toContainText("Active");

  const phone = await newPage(browser);
  const logIn = async (password: string) => {
    await phone.goto("/login");
    await phone.getByLabel("Username").fill(username);
    await phone.getByLabel("Password").fill(password);
    await phone.getByRole("button", { name: "Log in" }).click();
  };
  const refused = phone.getByRole("alert").filter({ hasText: "Wrong username or password" });
  await logIn(PW);
  await expect(phone.getByRole("button", { name: "Log out" })).toBeVisible();

  await row.getByRole("button", { name: "Edit Meera" }).click();
  await row.getByLabel("New password").fill(NEW_PW);
  await row.getByRole("button", { name: "Set password" }).click();
  await expect(row.getByRole("status")).toHaveText("Password set. Meera is signed out.");
  await expect(row.getByLabel("New password")).toHaveValue("");
  await phone.reload();
  await expect(phone).toHaveURL(/\/login$/);
  await logIn(PW);
  await expect(refused).toBeVisible();
  await logIn(NEW_PW);
  await expect(phone.getByRole("button", { name: "Log out" })).toBeVisible();

  await phone.getByRole("switch", { name: "Online for new rounds" }).click();   // a new rider starts Offline, and only an Online one can be added
  await expect(phone.getByRole("switch")).toHaveText("Online");
  const { id } = (await admin.json<{ id: string; username: string }[]>("/api/admin/riders")).find((r) => r.username === username)!;
  await admin.ok("PUT", `/api/admin/rounds/${rid}/riders/${id}`, { vehicle: "bike", capacity: 5, start: "office" });
  await row.getByRole("button", { name: "Deactivate" }).click();
  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toContainText("Active");
  await row.getByRole("button", { name: "Deactivate" }).click();
  for (const b of await row.getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await row.getByRole("button", { name: "Yes, deactivate" }).click();
  await expect(row.getByRole("status")).toHaveText("Deactivated. 1 round needs a new plan.");
  await expect(row.getByRole("button", { name: "Set password" })).toHaveCount(0);
  await phone.reload();
  await expect(phone).toHaveURL(/\/login$/);
  await logIn(NEW_PW);
  await expect(refused).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await row.getByRole("button", { name: "Reactivate" }).click();
  await expect(row.getByRole("status")).toHaveText("Reactivated.");
  await phone.reload();
  await expect(phone).toHaveURL(/\/login$/);   // the old session stays ended
  await logIn(NEW_PW);
  await expect(phone.getByRole("button", { name: "Log out" })).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await expectNoBrowserStorage(page);
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("readiness")).toContainText("1 not ready");   // the page behind shows the change at once
});
