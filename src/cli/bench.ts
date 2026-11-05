// Measures the scanner on a labelled corpus. Samples are read as text and never executed.
// Usage: tsx src/cli/bench.ts <root> <list-of-malware-dirs> <list-of-benign-dirs> [--show]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { buildBundle, type RawFile } from "@/core/ingest/bundle";
import { findSkills } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import type { ScanResult } from "@/core/types";

function walk(dir: string, root: string, out: RawFile[] = []): RawFile[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".git") walk(full, root, out); }
    else if (e.isFile() && statSync(full).size < 8_000_000) out.push({ path: relative(root, full), data: readFileSync(full) });
  }
  return out;
}

const errors = new Map<string, number>();

async function run(root: string, listFile: string) {
  const results: { dir: string; r: ScanResult }[] = [];
  let skipped = 0;
  for (const rel of readFileSync(listFile, "utf8").split("\n").filter(Boolean)) {
    const dir = join(root, rel);
    try {
      const files = walk(dir, dir);
      const skill = findSkills(files, null)[0] ?? files.find((f) => f.path === "SKILL.md")?.path;
      if (!skill) { skipped++; continue; }
      results.push({ dir: rel, r: await deepScan(buildBundle(files, skill, { kind: "upload" }), { offline: true }) });
    } catch (e) { skipped++; errors.set(String((e as Error).message).slice(0, 90), (errors.get(String((e as Error).message).slice(0, 90)) ?? 0) + 1); }
  }
  return { results, skipped };
}

const [root, malList, benList, flag] = process.argv.slice(2);
const pct = (n: number, d: number) => `${((n / Math.max(d, 1)) * 100).toFixed(1)}%`;
const mal = await run(root!, malList!), ben = await run(root!, benList!);
const count = (xs: { r: ScanResult }[], s: string[]) => xs.filter((x) => s.includes(x.r.status)).length;

console.log(`malicious n=${mal.results.length} skipped=${mal.skipped}`);
console.log(`  caught as fail:       ${pct(count(mal.results, ["fail"]), mal.results.length)}`);
console.log(`  caught as fail|warn:  ${pct(count(mal.results, ["fail", "warn"]), mal.results.length)}`);
console.log(`benign n=${ben.results.length} skipped=${ben.skipped}`);
console.log(`  false alarm fail:     ${pct(count(ben.results, ["fail"]), ben.results.length)}`);
console.log(`  false alarm fail|warn:${pct(count(ben.results, ["fail", "warn"]), ben.results.length)}`);

console.log("errors:", JSON.stringify([...errors].slice(0, 5)));
const tally = (xs: { r: ScanResult }[], sev: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) for (const rule of new Set(x.r.findings.filter((f) => sev.includes(f.severity)).map((f) => f.rule))) m.set(rule, (m.get(rule) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join(" ");
};
console.log("rules on malicious:", tally(mal.results, ["critical", "high", "medium"]));
console.log("rules on benign:   ", tally(ben.results, ["critical", "high", "medium"]));
if (flag === "--show") {
  const missed = mal.results.filter((x) => x.r.status === "pass").map((x) => x.dir.split("/").pop());
  console.log("missed sample:", missed.slice(0, 14).join(" "));
  const fa = ben.results.filter((x) => x.r.status === "fail").map((x) => `${x.dir.split("/").pop()}[${x.r.findings.filter((f) => f.severity === "critical").map((f) => f.rule).join(",")}]`);
  console.log("false fails:", fa.slice(0, 10).join(" "));
}
