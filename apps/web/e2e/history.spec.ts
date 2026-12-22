import { expect, test } from "@playwright/test";
import { Api, importRound, signIn } from "./phase2-helpers";

// M2: History in the real app, on a round this spec imports (synthetic orders, none completed).
test("an admin sees the seeded round in History, can search it, and a rider cannot read it", async ({ page, browser }) => {
  await signIn(page, "admin_e2e");
  await importRound(await Api.of(page));   // a fresh round, so it is among the last 15 however many rounds earlier specs left
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "History", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/history$/);
  await expect(page.getByRole("heading", { level: 1, name: "History." })).toBeVisible();

  // Other specs in the same database add rounds too, so it finds the imported customers by searching, not by counting rounds.
  const rounds = page.getByTestId("rounds").getByRole("button");
  await expect(rounds.first()).toContainText(/^(Today|Yesterday|\d+ \w{3}).* · (Morning|Afternoon|Evening)\d+ orders · \d+ completed$/);
  const search = page.getByRole("searchbox", { name: "Search customer, rider or date" });
  const rows = page.getByTestId("deliveries").getByRole("row");

  await search.fill("p2 customer 1");
  await expect(rounds.first()).toBeVisible();
  await expect(rows.nth(1)).toContainText("P2 Customer 1");
  await expect(rows.nth(1)).toContainText("—");                       // not completed: no time is invented
  await expect(rows.nth(1)).toContainText("Pending");
  await search.fill("no such person");
  await expect(page.getByText("No rounds match.")).toBeVisible();
  await search.fill("%");                                              // a wildcard character is just a character
  await expect(page.getByText("No rounds match.")).toBeVisible();

  const rider = await browser.newContext();
  const rp = await rider.newPage();
  await rp.goto("/login");
  await rp.getByLabel("Username").fill("rider_a_e2e");
  await rp.getByLabel("Password").fill((await import("./phase2-helpers")).state.passwords.rider_a_e2e);
  await rp.getByRole("button", { name: "Log in" }).click();
  await expect(rp).toHaveURL(/\/rider$/);
  await rp.goto("/admin/history");
  await expect(rp).toHaveURL(/\/rider$/);                            // the screen routes away; the API refusal is covered by pytest
  await rider.close();
});
