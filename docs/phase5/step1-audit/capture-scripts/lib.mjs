// Shared helpers for the Step 1 audit captures. Synthetic data only; credentials stay in creds.json (never printed).
import fs from "node:fs";
import path from "node:path";
import { chromium, request } from "/Users/satyamnirala/Projects/RouteWise/apps/web/node_modules/playwright/index.mjs";

export const SP = "/private/tmp/claude-501/s/948991104903/scratchpad";
export const BASE = "http://localhost:5199";
export const OUT = "/Users/satyamnirala/Projects/RouteWise/docs/phase5/step1-audit/screenshots";
export const creds = JSON.parse(fs.readFileSync(`${SP}/audit/creds.json`, "utf8"));
export const STATE = `${SP}/audit/state.json`;
export const loadState = () => (fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {});
export const saveState = (s) => fs.writeFileSync(STATE, JSON.stringify({ ...loadState(), ...s }, null, 1));

export const VIEWS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

export async function launch() { return chromium.launch(); }
export async function newPage(browser, view) {
  const ctx = await browser.newContext({ baseURL: BASE, ...VIEWS[view] });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.dismiss());
  return { ctx, page };
}

let counter = {};
export async function shot(page, view, group, name, opts = {}) {
  const dir = path.join(OUT, group);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${view}-${name}.png`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: file, fullPage: opts.fullPage ?? true });
  return file;
}

export async function signIn(page, username) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(creds.passwords[username]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/login"));
}

export class Api {
  constructor(ctx, csrf) { this.ctx = ctx; this.csrf = csrf; }
  static async login(username) {
    const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { Origin: BASE } });
    const r = await ctx.post("/api/auth/login", { data: { username, password: creds.passwords[username] } });
    if (r.status() !== 200) throw new Error(`login ${username} → ${r.status()}`);
    const s = await (await ctx.get("/api/auth/session")).json();
    return new Api(ctx, s.csrf_token);
  }
  async get(url) { const r = await this.ctx.get(url); if (!r.ok()) throw new Error(`GET ${url} → ${r.status()}`); return r.json(); }
  async send(method, url, data) {
    const r = await this.ctx.fetch(url, { method, data, headers: { "X-CSRF-Token": this.csrf, Origin: BASE } });
    const text = await r.text();
    if (!r.ok()) throw new Error(`${method} ${url} → ${r.status()} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
