// Stage 1: admin sign-in, empty states, Office/Warehouse, import preview + commit (desktop + mobile).
// Desktop does the state-changing work; mobile re-captures the same screens read-only where the state allows.
import { launch, newPage, shot, signIn, creds, saveState, loadState } from "./lib.mjs";

const G = "admin";
const browser = await launch();

async function emptyStates(view) {
  const { ctx, page } = await newPage(browser, view);
  await page.goto("/login");
  await shot(page, view, G, "01-signin");
  await page.getByLabel("Username").fill("audit_admin");
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("alert").waitFor();
  await shot(page, view, G, "02-signin-error");
  await signIn(page, "audit_admin");
  await page.waitForTimeout(600);
  await shot(page, view, G, "03-orders-empty");
  await page.goto("/admin/round"); await page.waitForTimeout(500);
  await shot(page, view, G, "04-round-setup-empty");
  await page.goto("/admin/plan"); await page.waitForTimeout(500);
  await shot(page, view, G, "05-plan-empty");
  await page.goto("/admin/settings"); await page.waitForTimeout(700);
  await shot(page, view, G, "06-office-riders-before");
  await ctx.close();
}

await emptyStates("desktop");
await emptyStates("mobile");

// Desktop: set Office and Warehouse through the UI.
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin");
  await page.goto("/admin/settings"); await page.waitForTimeout(500);
  for (const [kind, id] of [["Office", "office"], ["Warehouse", "warehouse"]]) {
    const sec = page.locator(`[data-testid="${id}"], section:has(h2:text-is("${kind}"))`).first();
    const p = creds.points[id];
    await sec.getByLabel(/Coordinates/).fill(`${p.lat}, ${p.lng}`);
    await sec.getByRole("button", { name: new RegExp(`^(Set|Save) ${kind}`) }).click();
    await page.waitForTimeout(700);
  }
  await shot(page, "desktop", G, "07-office-riders-after");
  await ctx.close();
}

// Desktop: import page, upload, preview, commit.
{
  const { ctx, page } = await newPage(browser, "desktop");
  await signIn(page, "audit_admin");
  await page.goto("/admin/import"); await page.waitForTimeout(400);
  await shot(page, "desktop", G, "08-import-empty");
  await page.getByLabel("Excel file").setInputFiles("/private/tmp/claude-501/s/948991104903/scratchpad/audit/audit-orders.xlsx");
  await page.getByRole("button", { name: "Upload and preview" }).click();
  await page.getByTestId("preview").waitFor();
  await page.waitForTimeout(500);
  await shot(page, "desktop", G, "09-import-preview");
  console.log("preview text:", (await page.getByTestId("preview").innerText()).slice(0, 1500));
  await ctx.close();
}
await browser.close();
