import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import AdminAccounts from "./components/AdminAccounts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const NINA = { id: "n", username: "nina", account_active: true, temporary_password: true };
const sent: { url: string; method?: string; body: unknown }[] = [];
function stub(answer: (url: string) => [number, object]) {
  sent.length = 0;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    if (init.method && init.method !== "GET") sent.push({ url, method: init.method, body: init.body && JSON.parse(init.body as string) });
    const [status, body] = answer(url);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("admin accounts", () => {
  const open = (status: number, answer: object) => {
    stub(() => [status, answer]);
    const reload = vi.fn();
    render(<AdminAccounts admins={[NINA]} onReload={reload} onUnauthorized={() => {}} />);
    return reload;
  };

  it("adds an admin with a temporary password", async () => {
    const reload = open(201, { ...NINA, username: "omar" });
    press("Add admin");
    type("Username", "omar"); type("Temporary password", "temporary-secret");
    press("Add admin");
    expect(await screen.findByText("omar added.")).toBeTruthy();
    expect(sent).toEqual([{ url: "/api/admin/admins", method: "POST", body: { username: "omar", password: "temporary-secret" } }]);
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText("Temporary password")).toBeNull();
  });

  it("resets a password and clears the field", async () => {
    open(200, NINA);
    press("Edit nina"); type("Temporary password", "temporary-secret"); press("Reset password");
    expect(await screen.findByText("Temporary password set. nina is signed out.")).toBeTruthy();
    expect(sent).toEqual([{ url: "/api/admin/admins/n/password", method: "PUT", body: { password: "temporary-secret" } }]);
    expect((screen.getByLabelText("Temporary password") as HTMLInputElement).value).toBe("");
  });

  it("deactivates only after a second press, and says why the last admin stays", async () => {
    open(422, { detail: "This is the last active admin; add another admin first" });
    press("Edit nina"); press("Deactivate");
    expect(sent).toEqual([]);
    press("Yes, deactivate");
    expect(await screen.findByText("This is the last active admin; add another admin first")).toBeTruthy();
    expect(sent.map((s) => [s.method, s.url])).toEqual([["POST", "/api/admin/admins/n/deactivate"]]);
  });
});

it("a temporary password shows only the page to replace it, and then the admin pages open", async () => {
  let temporary = true;
  stub((url) => {
    if (url === "/api/auth/password") { temporary = false; return [200, { ok: true }]; }
    return url === "/api/auth/session" ? [200, { username: "nina", role: "admin", rider_name: null, csrf_token: "t", must_change_password: temporary }] : [200, []];
  });
  render(<MemoryRouter initialEntries={["/admin/history"]}><App /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "Choose your password" })).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  type("New password", "my-own-secret-22"); press("Save password");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Choose your password" })).toBeNull());
  expect(sent).toEqual([{ url: "/api/auth/password", method: "POST", body: { password: "my-own-secret-22" } }]);
  expect(await screen.findByRole("link", { name: "History" })).toBeTruthy();
});
