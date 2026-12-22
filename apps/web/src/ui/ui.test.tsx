import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusDot, Track } from "./primitives";

describe("primitives", () => {
  it("StatusDot is a dot plus a text label (never colour alone)", () => {
    render(<StatusDot tone="amber">Fix pin</StatusDot>);
    expect(screen.getByText("Fix pin").firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });

  it("Track clamps to its range and reads as a progressbar", () => {
    const { rerender } = render(<Track value={9} max={6} label="Assigned" />);
    expect(screen.getByRole("progressbar", { name: "Assigned" }).getAttribute("aria-valuenow")).toBe("6");
    rerender(<Track value={3} max={0} label="Assigned" />);
    expect(screen.getByRole("progressbar").firstElementChild?.getAttribute("style")).toContain("width: 0%");
  });
});
