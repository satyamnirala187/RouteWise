import { launch, newPage, shot, signIn, loadState } from "./lib.mjs";
const G = "rider", { rid } = loadState();
const browser = await launch();
const { ctx, page } = await newPage(browser, "mobile");
await signIn(page, "audit_asha"); await page.goto(`/rider?round=${rid}`); await page.waitForTimeout(1500);
await shot(page, "mobile", G, "05-route-list-top");
const codes = await page.getByTestId("rider-order").evaluateAll(els => els.map(e => e.innerText.match(/RW-\d+/)?.[0]));
console.log("codes:", codes.join(","));
await shot(page, "mobile", G, "06-route-list-full");
// Postpone the first (next) customer via "Customer unavailable"
await page.getByTestId("next-unavailable").click(); await page.waitForTimeout(1200);
await shot(page, "mobile", G, "07-postponed-next-customer");
// Mark delivered on the new next customer
const first = codes[1];
await page.getByRole("button", { name: `Mark delivered: ${first}`, exact: true }).click(); await page.waitForTimeout(500);
await shot(page, "mobile", G, "08-delivered-confirm-prompt");
await page.getByRole("button", { name: "Yes, delivered" }).click(); await page.waitForTimeout(1200);
await shot(page, "mobile", G, "09-after-delivered");
// reroute
await page.getByTestId("reroute-open").click().catch(() => console.log("no reroute-open")); await page.waitForTimeout(600);
await shot(page, "mobile", G, "10-reroute-choices");
console.log("reroute choices:", (await page.getByTestId("reroute-choices").innerText().catch(() => "?")).slice(0, 600));
await ctx.close(); await browser.close();
