import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RiderProfile } from "./api";
import RiderAccounts from "./components/RiderAccounts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const DEV: RiderProfile = { id: "d", username: "dev.r", display_name: "Dev", default_vehicle: "scooter", place: "A", online: true, account_active: true, version: 1 };

function open(status: number, answer: object, rider = DEV) {
  const sent: { url: string; method?: string; body: unknown }[] = [], reload = vi.fn(), signedOut = vi.fn();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method, body: init.body && JSON.parse(init.body as string) });
    return Promise.resolve(new Response(JSON.stringify(answer), { status }));
  });
  function Page() {
    const [riders, setRiders] = useState([rider]);
    return <RiderAccounts riders={riders} onSaved={(r) => setRiders([r])} onReload={reload} onUnauthorized={signedOut} />;
  }
  render(<Page />);
  return { sent, reload, signedOut };
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("rider accounts", () => {
  it("adds a rider and leaves no password on the page", async () => {
    const { sent, reload } = open(201, { ...DEV, id: "n", display_name: "Esha" });
    press("Add rider");
    type("Name", "Esha"); type("Username", "esha"); type("Default vehicle", "bike"); type("Password", "a-long-password"); type("Delivers only from", "B");
    press("Add rider");
    expect(await screen.findByText("Esha added.")).toBeTruthy();
    expect(sent).toEqual([{ url: "/api/admin/riders", method: "POST", body: { display_name: "Esha", username: "esha", default_vehicle: "bike", place: "B", password: "a-long-password" } }]);
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText("Password")).toBeNull();
  });

  it("keeps the form when the username is taken", async () => {
    open(409, { detail: "That username is taken" });
    press("Add rider");
    type("Name", "Esha"); type("Username", "dev.r"); type("Default vehicle", "bike"); type("Password", "a-long-password"); type("Delivers only from", "B");
    press("Add rider");
    expect(await screen.findByText("That username is taken")).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Esha");
  });

  it("sets a password, hidden until asked for, and clears the field", async () => {
    const { sent } = open(200, { ok: true });
    press("Edit Dev");
    const field = screen.getByLabelText("New password") as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.click(screen.getByLabelText("Show password"));
    expect(field.type).toBe("text");
    type("New password", "another-long-password");
    press("Set password");
    expect(await screen.findByText("Password set. Dev is signed out.")).toBeTruthy();
    expect(sent).toEqual([{ url: "/api/admin/riders/d/password", method: "PUT", body: { password: "another-long-password" } }]);
    expect(field.value).toBe("");
  });

  it("deactivates only after a second press, then says which work is left", async () => {
    const { sent } = open(200, { ...DEV, account_active: false, rounds_invalidated: 1 });
    press("Edit Dev"); press("Deactivate");
    expect(document.activeElement?.textContent).toBe("Cancel");
    press("Cancel");
    expect(sent).toEqual([]);
    press("Deactivate"); press("Yes, deactivate");
    expect(await screen.findByText("Deactivated. 1 round needs a new plan.")).toBeTruthy();
    expect(sent.map((s) => [s.method, s.url])).toEqual([["POST", "/api/admin/riders/d/deactivate"]]);
    expect(screen.getByText("Deactivated")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /password|^deactivate/i })).toBeNull();
  });

  it("reactivates a deactivated rider, who can then get a password or be deactivated again", async () => {
    const { sent } = open(200, DEV, { ...DEV, account_active: false });
    press("Edit Dev"); press("Reactivate");
    expect(await screen.findByText("Reactivated.")).toBeTruthy();
    expect(sent.map((s) => [s.method, s.url])).toEqual([["POST", "/api/admin/riders/d/reactivate"]]);
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set password" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Deactivate" })).toBeTruthy();   // asks again: not left open on the confirmation
  });

  it("goes to sign-in when the admin's own session has ended", async () => {
    const { signedOut } = open(401, { detail: "Not signed in" });
    press("Edit Dev"); type("New password", "another-long-password"); press("Set password");
    await waitFor(() => expect(signedOut).toHaveBeenCalledOnce());
  });
});
