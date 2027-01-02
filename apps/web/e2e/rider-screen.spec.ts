// M6: the approved rider screen as a rider meets it (nothing is unfolded for the test): actions in reach, folded rows, the
// confirmation before Completed, the real offline state. Synthetic customers, public points, recorded matrices.
import { expect, test } from "@playwright/test";
import { Api, ensureDepots, expectNoHorizontalOverflow, gotoRound, hold, newPage, prepareRound, signIn } from "./phase2-helpers";
import { edit, guardExternal, newRound, orderCard, ordersOf, plan } from "./phase3-helpers";

test.afterEach(() => hold(false));

test("the next stop fills the first screen, and the full route opens row by row", async ({ browser }) => {
  const admin = await Api.login("admin_e2e");
  await ensureDepots(admin);
  const rid = await newRound(admin);
  await prepareRound(admin, rid, [{ user: "p2_dev", vehicle: "bike", capacity: 8, start: "warehouse", kind: "office" }]);
  const codes = (await plan(admin, rid)).Dev;
  await edit(admin, rid, codes[0], { instructions: "Second gate (synthetic)" });
  const status = async (code: string) => (await ordersOf(admin, rid))[code].status;

  const rp = await newPage(browser);
  const external = await guardExternal(rp);
  await signIn(rp, "p2_dev");
  await gotoRound(rp, "/rider", rid);
  const stop = rp.getByTestId("next-customer");
  await expect(stop).toHaveAttribute("data-order", codes[0]);
  await expect(stop).toContainText("Second gate (synthetic)");   // the rider's note is not hidden in the folded list
  await expect(rp.locator("header")).toContainText("Online");

  // Navigate, then Call and Completed (56 px or taller), then Customer unavailable, a smaller button: all on the first screen, in the lower half on a phone.
  const height = rp.viewportSize()!.height;
  let above = 0;
  for (const id of ["next-navigate", "next-call", "next-completed", "next-unavailable"]) {
    const box = (await stop.getByTestId(id).boundingBox())!;
    expect(box.height, id).toBeGreaterThanOrEqual(id === "next-unavailable" ? 44 : 56);
    if (id === "next-unavailable") expect(box.width).toBeLessThan(260);
    expect(box.y + box.height, id).toBeLessThanOrEqual(height);
    expect(box.y, id).toBeGreaterThanOrEqual(Math.max(above, height / 2));
    above = box.y;
  }
  await expect(stop.getByTestId("next-completed")).toHaveCSS("background-color", "rgb(23, 188, 146)");
  await expect(stop.getByTestId("next-completed")).toHaveCSS("color", "rgb(17, 17, 15)");
  await expect(stop.getByTestId("next-unavailable")).toHaveCSS("border-top-color", "rgb(17, 17, 15)");
  await expect(rp.locator("body")).not.toContainText(/Phone \d|Plan version|My setup|\.xlsx/);
  await expect(rp.getByRole("button", { name: "Refresh" })).toHaveCount(0);

  // A double tap on Completed cannot deliver: it only takes the photo. The question is on the first screen too.
  await stop.getByTestId("next-completed").dblclick();
  await expect(stop.getByAltText("Your photo of the delivery")).toBeVisible();
  expect(await status(codes[0])).toBe("Pending");
  await expect(stop.getByText("You cannot undo this")).toBeInViewport();
  for (const name of ["Yes, delivered", "Retake", "Cancel"]) await expect(stop.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await stop.getByRole("button", { name: "Cancel" }).click();
  await stop.getByTestId("next-completed").click();
  await expect(stop.getByTestId("next-confirm")).toContainText("You cannot undo this");
  await stop.getByRole("button", { name: "Yes, delivered" }).click();
  await expect(rp.getByTestId("toast")).toContainText("Completed");
  await expect(stop).toHaveAttribute("data-order", codes[1]);
  await expect(rp.getByTestId("toast")).toHaveText("");           // and it goes away by itself
  await stop.getByTestId("next-unavailable").click();
  await expect(rp.getByTestId("toast")).toContainText("Postponed · will return");
  await expect(stop).toHaveAttribute("data-order", codes[2]);

  // The route is folded; a row opens to that order's details and actions, and a Postponed order can be returned.
  const row = orderCard(rp, codes[1]);
  await expect(row).not.toBeVisible();
  await rp.getByText("Full route").click();
  await expect(row).toContainText("Postponed");
  const back = row.getByRole("button", { name: `Return to Pending: ${codes[1]}` });
  await expect(back).not.toBeVisible();
  await row.getByTestId("customer").click();
  await back.click();
  await expect(stop).toHaveAttribute("data-order", codes[1]);

  // Offline says when the shown route was read and how many changes wait; back online they are sent without a tap.
  await rp.context().setOffline(true);
  await expect(rp.locator("header")).toContainText(/Offline · route from \d\d:\d\d$/);
  await stop.getByTestId("next-unavailable").click();
  await expect(rp.locator("header")).toContainText(/Offline · route from \d\d:\d\d · 1 queued/);
  expect(await status(codes[1])).toBe("Pending");
  await rp.context().setOffline(false);
  await expect(rp.getByTestId("toast")).toContainText("1 update saved", { timeout: 15_000 });   // sent at once, shown when the screen is left alone for a moment
  await expect(rp.locator("header")).toContainText("Online");
  expect(await status(codes[1])).toBe("Postponed");

  expect(external).toEqual([]);
  await expectNoHorizontalOverflow(rp);
  await rp.context().close();
  await admin.ctx.dispose();
});
