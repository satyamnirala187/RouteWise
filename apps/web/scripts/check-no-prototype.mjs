// Fails when a finished build (or the source tree) still carries the review prototype: its route, its synthetic-data label or its folder.
// Usage: node scripts/check-no-prototype.mjs [buildDir]   (default: dist)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(process.argv[2] ?? "dist");
const FORBIDDEN = [/["'`]\/prototype\b/, /synthetic data/i, /Prototype ·/];
const problems = [];

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
if (!existsSync(dir)) { console.error(`no build at ${dir}; run vite build first`); process.exit(2); }
for (const f of walk(dir).filter((f) => /\.(js|css|html)$/.test(f))) {
  const text = readFileSync(f, "utf8");
  for (const re of FORBIDDEN) if (re.test(text)) problems.push(`${f}: matches ${re}`);
}
if (existsSync(fileURLToPath(new URL("../src/prototype", import.meta.url)))) problems.push("src/prototype exists");

if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`no prototype route, synthetic-data label or prototype folder (${dir})`);
