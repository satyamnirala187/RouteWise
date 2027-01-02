// A FastAPI server that a spec owns: it serves one built web app (a directory) on a free port and can really be
// stopped, so "offline" means a refused connection for the page AND for the service worker's own requests.
// Never the owner's phone server and never the routewise_phone database: it uses the isolated e2e database.
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { emitWorker } from "../vite-plugin-shell.ts";
import { camera, state } from "./phase2-helpers";

const API_DIR = path.resolve(process.cwd(), "../../services/api");   // Playwright runs from apps/web
/** The build the Playwright config made for the specs (never apps/web/dist, which the phone server serves). */
export const E2E_DIST = path.resolve(process.cwd(), ".e2e-dist");

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
  });
}

export function copyBuild(from: string, to: string): string {
  cpSync(from, to, { recursive: true });
  return to;
}

/** A SECOND build for update tests, derived from a finished one: the app's JavaScript changes (so it gets a new content-hashed
 * name, as Vite would give it), index.html points at it, and sw.js is generated again by the real generator from the files that
 * are there. It is not a second Vite run; the first build's files are the only input. */
export function secondBuild(from: string, to: string): string {
  copyBuild(from, to);
  rmSync(path.join(to, "sw.js"));
  const old = readdirSync(path.join(to, "assets")).find((f) => f.endsWith(".js"))!;
  const body = readFileSync(path.join(to, "assets", old), "utf8") + "\n/* second build */\n";
  const next = `index-${createHash("sha256").update(body).digest("base64url").slice(0, 8)}.js`;
  writeFileSync(path.join(to, "assets", next), body);
  rmSync(path.join(to, "assets", old));
  const html = readFileSync(path.join(to, "index.html"), "utf8");
  writeFileSync(path.join(to, "index.html"), html.replace(old, next));
  emitWorker(to);
  return to;
}

export class ShellServer {
  private proc: ChildProcess | null = null;
  private log = "";
  private constructor(readonly port: number) {}

  static async create(): Promise<ShellServer> { return new ShellServer(await freePort()); }

  /** The same origin every time this object starts, so a browser keeps its worker and caches across restarts. */
  get origin() { return `http://localhost:${this.port}`; }

  async start(dist: string): Promise<void> {
    if (this.proc) throw new Error("already running");
    const proc = spawn(path.join(API_DIR, ".venv/bin/uvicorn"),
      ["--factory", "scripts.e2e_shell_app:get_app", "--app-dir", API_DIR, "--host", "127.0.0.1", "--port", String(this.port), "--log-level", "warning"],
      { env: { ...process.env, E2E_WEB_DIST: dist, DATABASE_URL: process.env.E2E_DATABASE_URL ?? "", ROUTEWISE_ALLOWED_ORIGINS: this.origin, ROUTEWISE_RESOLVE_SHORT_LINKS: "false" },
        stdio: ["ignore", "pipe", "pipe"] });
    this.proc = proc;
    proc.stdout!.on("data", (d) => { this.log += d; });
    proc.stderr!.on("data", (d) => { this.log += d; });
    const end = Date.now() + 60_000;
    for (;;) {
      if (proc.exitCode !== null) throw new Error(`server exited early: ${this.log.slice(-800)}`);
      try { if ((await fetch(`http://127.0.0.1:${this.port}/api/health`)).ok) return; } catch { /* not up yet */ }
      if (Date.now() > end) throw new Error(`server did not start: ${this.log.slice(-800)}`);
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  /** Really stops it: the port refuses connections afterwards. */
  async stop(): Promise<void> {
    const proc = this.proc;
    if (!proc) return;
    this.proc = null;
    const done = new Promise<void>((resolve) => proc.once("exit", () => resolve()));
    proc.kill("SIGTERM");
    const t = setTimeout(() => proc.kill("SIGKILL"), 2_000);   // keep-alive connections can hold a graceful stop open
    await done;
    clearTimeout(t);
  }
}

export const controlled = (page: Page) => page.evaluate(() => !!navigator.serviceWorker.controller);
export const connectScreen = (page: Page) => page.getByRole("heading", { name: "No connection" });

/** First visit online: the worker installs, activates and takes control of the page. */
export async function install(page: Page, origin: string, route = "/login") {
  await page.goto(origin + route);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => controlled(page)).toBe(true);
}

export async function signInAt(page: Page, origin: string, username: string) {
  await page.goto(origin + "/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(state.passwords[username]);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("button", { name: "Log out" }).first()).toBeVisible();
}

export async function run(browser: Browser, body: (server: ShellServer, ctx: BrowserContext) => Promise<void>, dist = E2E_DIST) {
  const server = await ShellServer.create();
  await server.start(dist);
  const ctx = await browser.newContext({ serviceWorkers: "allow" });
  camera(ctx);
  try { await body(server, ctx); } finally { await ctx.close(); await server.stop(); }
}

/** One record of the app's IndexedDB, read straight from the browser; null when there is no such database. */
async function record<T>(page: Page, db: string, store: string, key: string): Promise<T | null> {
  return page.evaluate(async ([name, from, k]) => {
    if (!(await indexedDB.databases()).some((d) => d.name === name)) return null;
    const open = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    try { return await new Promise((ok, no) => { const r = open.transaction(from).objectStore(from).get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { open.close(); }
  }, [db, store, key]) as Promise<T | null>;
}
export const savedRoute = (page: Page) => record<{ username: string; saved_at: number; rounds: { round_id: string }[] }>(page, "routewise", "snapshot", "route");
export const queued = async (page: Page) => (await record<Record<string, unknown>[]>(page, "routewise-queue", "queue", "changes")) ?? [];

/** A rider signed in under the worker, with their route on screen and saved. */
export async function riderOn(page: Page, server: ShellServer, rid: string, user = "p2_asha") {
  await install(page, server.origin);
  await signInAt(page, server.origin, user);
  await page.goto(`${server.origin}/rider?round=${rid}`);
  await expect(page.getByTestId("next-name")).toBeVisible();
  await expect.poll(async () => (await savedRoute(page))?.rounds.some((r) => r.round_id === rid)).toBe(true);
}
