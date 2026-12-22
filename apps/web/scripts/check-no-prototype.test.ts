import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("check-no-prototype script", () => {
  const run = (text: string) => {
    const dir = mkdtempSync(join(tmpdir(), "rw-dist-"));
    writeFileSync(join(dir, "index.js"), text);
    try { execFileSync("node", ["scripts/check-no-prototype.mjs", dir], { stdio: "pipe" }); return 0; } catch (e) { return (e as { status: number }).status; }
  };
  it("passes a clean build and fails one with the prototype route or label", () => {
    expect(run("Object.prototype.x=1")).toBe(0);                 // the word alone is fine (React uses it)
    expect(run('route("/prototype/*")')).toBe(1);
    expect(run("Synthetic data")).toBe(1);
  });
});
