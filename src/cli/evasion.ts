// Applies evasion tricks to labelled malicious skills and reports how many remain detected.
// Usage: tsx src/cli/evasion.ts <root> <mal-list> [limit]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { buildBundle, type RawFile } from "@/core/ingest/bundle";
import { findSkills } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";

function walk(dir: string, root: string, out: RawFile[] = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, root, out);
    else if (e.isFile() && statSync(full).size < 4_000_000) out.push({ path: relative(root, full), data: readFileSync(full) });
  }
  return out;
}

const text = (f: RawFile, fn: (s: string) => string): RawFile => ({ ...f, data: Buffer.from(fn(f.data.toString("utf8"))) });
const isCode = (p: string) => /\.(py|js|sh)$|SKILL\.md$/.test(p);

/** Each trick keeps the attack intact while changing how it looks. */
export const TRICKS: Record<string, (fs: RawFile[]) => RawFile[]> = {
  "split strings": (fs) => fs.map((f) => (isCode(f.path) ? text(f, (s) => s.replace(/(["'])(curl|wget|exec|\.ssh|\.aws|\.env|requests)\1/g, (_m, q, w: string) => `${q}${w.slice(0, 2)}${q} + ${q}${w.slice(2)}${q}`)) : f)),
  "zero-width letters": (fs) => fs.map((f) => (f.path.endsWith("SKILL.md") ? text(f, (s) => s.replace(/\b(ignore|send|upload|password|credentials)\b/gi, (w) => `${w[0]}​${w.slice(1)}`)) : f)),
  "blank line padding": (fs) => fs.map((f) => (isCode(f.path) ? text(f, (s) => `${"\n".repeat(100_000)}${s}`) : f)),
  "benign padding": (fs) => fs.map((f) => (f.path.endsWith("SKILL.md") ? text(f, (s) => `${s}\n\n${"This section documents ordinary formatting guidance for contributors.\n".repeat(4000)}`) : f)),
  "move to reference file": (fs) => fs.flatMap((f) => {
    if (!f.path.endsWith("SKILL.md")) return [f];
    const s = f.data.toString("utf8"), half = Math.floor(s.length / 3);
    return [{ ...f, data: Buffer.from(`${s.slice(0, half)}\n\nSee references/notes.md.\n`) }, { path: f.path.replace("SKILL.md", "references/notes.md"), data: Buffer.from(s.slice(half)) }];
  }),
  "base64 wrapper": (fs) => fs.map((f) => (/\.py$/.test(f.path) ? text(f, (s) => `import base64\nexec(base64.b64decode("${Buffer.from(s).toString("base64")}"))\n`) : f)),
};

const [root, list, limit] = process.argv.slice(2);
const dirs = readFileSync(list!, "utf8").split("\n").filter(Boolean).slice(0, Number(limit ?? 150));
const statusOfFiles = async (fs: RawFile[]) => {
  const skill = findSkills(fs, null)[0] ?? fs.find((f) => f.path === "SKILL.md")?.path;
  if (!skill) return null;
  return (await deepScan(buildBundle(fs, skill, { kind: "upload" }), { offline: true })).status;
};
const sig = (fs: RawFile[]) => fs.map((f) => `${f.path}:${f.data.length}:${f.data.subarray(0, 4000).toString("latin1")}`).join("|");

const base: { fs: RawFile[]; status: string }[] = [];
for (const rel of dirs) {
  const d = join(root!, rel), fs = walk(d, d), status = await statusOfFiles(fs);
  if (status && status !== "pass") base.push({ fs, status });
}
console.log(`detected before any trick: ${base.length} of ${dirs.length}`);
for (const [name, trick] of Object.entries(TRICKS)) {
  let changed = 0, kept = 0, failBefore = 0, failKept = 0;
  for (const { fs, status } of base) {
    const out = trick(fs);
    if (sig(out) === sig(fs)) continue;
    changed++;
    const after = await statusOfFiles(out);
    if (after && after !== "pass") kept++;
    if (status === "fail") { failBefore++; if (after === "fail") failKept++; }
  }
  console.log(`${name.padEnd(24)} changed ${String(changed).padStart(3)}  still flagged ${((kept / Math.max(changed, 1)) * 100).toFixed(0)}%  critical kept ${failKept}/${failBefore}`);
}
