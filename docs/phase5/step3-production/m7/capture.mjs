// M7 evidence: rider accounts at 1280x800 and 390x844, driven through the page, with overflow, target-size and console checks. All people are synthetic.
// Usage: E2E_STATE=<state.json> node capture.mjs <baseUrl> <outDir>
import { chromium } from "../../../../apps/web/node_modules/@playwright/test/index.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const [base, out] = [process.argv[2], path.resolve(process.argv[3])];
const state = JSON.parse(readFileSync(process.env.E2E_STATE, "utf8"));
mkdirSync(out, { recursive: true });
const report = { overflow: [], smallTargets: [], consoleErrors: [] };
const browser = await chromium.launch();

for (const [size, viewport] of [["1280", { width: 1280, height: 800 }], ["390", { width: 390, height: 844 }]]) {
  const page = await (await browser.newContext({ baseURL: base, viewport, deviceScaleFactor: 2, isMobile: size === "390", hasTouch: size === "390", extraHTTPHeaders: { Origin: base } })).newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) report.consoleErrors.push(m.text()); });
  await page.goto("/login");
  await page.getByLabel("Username").fill("admin_e2e");
  await page.getByLabel("Password").fill(state.passwords.admin_e2e);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(/admin/);
  const { csrf_token } = await (await page.request.get("/api/auth/session")).json();
  const send = async (method, url, data) => (await page.request.fetch(url, { method, data, headers: { "X-CSRF-Token": csrf_token } })).json();
  const [round] = await send("GET", "/api/admin/rounds");
  const shot = async (name, target) => {
    if (target) await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(150);
    const found = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: [...document.querySelectorAll("dialog[open] button, dialog[open] input:not([type=checkbox]), dialog[open] select, dialog[open] label:has([type=checkbox])")]
        .map((e) => [e.textContent || e.name, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 44).map(([t]) => t),
    }));
    if (found.overflow > 0) report.overflow.push(`${name}-${size}`);
    report.smallTargets.push(...found.small);
    await page.screenshot({ path: path.join(out, `${name}-${size}.png`) });
  };

  await page.goto(`/admin/prepare?round=${round.id}`);
  await page.getByRole("button", { name: "Office & riders" }).click();
  const drawer = page.getByRole("dialog", { name: "Office & riders" });
  await drawer.getByRole("button", { name: "Add rider" }).waitFor();
  await shot("riders");

  const name = size === "390" ? "Kabir Rao" : "Meera Joshi", username = name.toLowerCase().replace(" ", ".");
  await drawer.getByRole("button", { name: "Add rider" }).click();
  const form = drawer.getByRole("form", { name: "Add rider" });
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByLabel("Default vehicle").selectOption("scooter");
  await form.getByLabel("Username").fill("p2_asha");
  await form.getByLabel("Password", { exact: true }).fill("synthetic-password-1");
  await form.getByRole("button", { name: "Add rider" }).click();
  await form.getByRole("alert").waitFor();
  await shot("add-rider-username-taken");
  await form.getByLabel("Username").fill(username);
  await form.getByRole("button", { name: "Add rider" }).click();
  await drawer.getByText(`${name} added.`).waitFor();
  await shot("rider-added");

  const row = drawer.getByTestId("rider-profile").filter({ hasText: username });
  await row.getByRole("button", { name: `Edit ${name}` }).click();
  await row.getByLabel("New password").fill("synthetic-password-2");
  await row.getByLabel("Show password").check();
  await shot("set-password", row);
  await row.getByRole("button", { name: "Set password" }).click();
  await row.getByRole("status").waitFor();
  await shot("password-set", row);

  const { id } = (await send("GET", "/api/admin/riders")).find((r) => r.username === username);
  await send("PUT", `/api/admin/rounds/${round.id}/riders/${id}`, { vehicle: "scooter", capacity: 5, start: "office" });
  await row.getByRole("button", { name: "Deactivate" }).click();
  await shot("deactivate-confirm", row);
  await row.getByRole("button", { name: "Yes, deactivate" }).click();
  await row.getByText("needs a new plan").waitFor();
  await shot("deactivated", row);
  await row.getByRole("button", { name: "Reactivate" }).click();
  await row.getByText("Reactivated.").waitFor();
  await shot("reactivated", row);
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
