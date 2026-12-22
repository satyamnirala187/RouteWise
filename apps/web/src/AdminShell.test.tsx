import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { setCsrfToken } from "./api";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
beforeEach(() => setCsrfToken(null));

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const admin = { username: "admin_e2e", role: "admin", rider_name: null, csrf_token: "t" };
const calls: string[] = [];
function stubAdmin() {
  calls.length = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));   // jsdom has none; the Orders page asks
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return url === "/api/auth/session" ? json(200, admin) : url === "/api/auth/logout" ? json(200, { ok: true }) : json(200, []);
  });
}
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);

describe("admin shell", () => {
  it("has exactly Prepare, Live and History in the main navigation, with Prepare active on /admin/prepare", async () => {
    stubAdmin();
    open("/admin/prepare");
    const main = await screen.findByRole("navigation", { name: "Main" });
    expect(within(main).getAllByRole("link").map((a) => a.textContent)).toEqual(["Prepare", "Live", "History"]);
    expect(within(main).getByRole("link", { name: "Prepare" }).getAttribute("aria-current")).toBe("page");
  });

  it("sends the old /admin address to Prepare and keeps the selected round", async () => {
    stubAdmin();
    open("/admin?round=abc");
    const main = await screen.findByRole("navigation", { name: "Main" });
    await waitFor(() => expect(within(main).getByRole("link", { name: "Prepare" }).getAttribute("aria-current")).toBe("page"));
    expect(within(main).getByRole("link", { name: "Prepare" }).getAttribute("href")).toBe("/admin/prepare?round=abc");   // round survives the redirect
  });

  it("keeps the old screens reachable and shows no data on the Live and History placeholders", async () => {
    stubAdmin();
    open("/admin/live");
    const earlier = await screen.findByRole("navigation", { name: "Earlier screens" });
    expect(within(earlier).getAllByRole("link").map((a) => a.textContent)).toEqual(["Round setup", "Plan", "Import", "Office & riders"]);
    expect(screen.getByRole("heading", { name: "Live round." })).toBeTruthy();
    expect(calls.filter((c) => c.includes("/api/admin"))).toEqual([]);   // nothing is fetched or invented
  });

  it("Log out asks the server to end the session and shows the log-in page", async () => {
    stubAdmin();
    open("/admin/prepare");
    await screen.findByRole("navigation", { name: "Main" });
    fireEvent.click(screen.getAllByRole("button", { name: "Log out" })[0]);
    expect(await screen.findByRole("button", { name: "Log in" })).toBeTruthy();
    expect(calls).toContain("POST /api/auth/logout");
  });
});
