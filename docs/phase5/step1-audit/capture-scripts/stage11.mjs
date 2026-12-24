import { launch, newPage, shot, signIn, loadState } from "./lib.mjs";
const { rid } = loadState();
const b = await launch(); const { ctx, page } = await newPage(b, "mobile");
await signIn(page, "audit_admin"); await page.goto(`/admin?round=${rid}`); await page.waitForTimeout(1200);
await page.getByTestId("stop-groups").locator("summary").click(); await page.waitForTimeout(300);
await shot(page, "mobile", "admin", "17-same-building-grouped-state");
await b.close();
