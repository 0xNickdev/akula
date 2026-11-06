// Fits the risk score on a labelled split and picks thresholds. Usage: tsx src/cli/train.ts <root> <mal-list> <ben-list>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { buildBundle, type RawFile } from "@/core/ingest/bundle";
import { findSkills } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import { FEATURES, featuresOf } from "@/core/scan/score";

function walk(dir: string, root: string, out: RawFile[] = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".git") walk(full, root, out); }
    else if (e.isFile() && statSync(full).size < 8_000_000) out.push({ path: relative(root, full), data: readFileSync(full) });
  }
  return out;
}

const [root, malList, benList] = process.argv.slice(2);
const X: number[][] = [], y: number[] = [];
for (const [list, label] of [[malList!, 1], [benList!, 0]] as const) {
  for (const rel of readFileSync(list, "utf8").split("\n").filter(Boolean)) {
    const dir = join(root!, rel), files = walk(dir, dir);
    const skill = findSkills(files, null)[0] ?? files.find((f) => f.path === "SKILL.md")?.path;
    if (!skill) continue;
    const b = buildBundle(files, skill, { kind: "upload" });
    const r = await deepScan(b, { offline: true });
    const f = featuresOf(b, r.findings);
    X.push(FEATURES.map((k) => f[k])); y.push(label);
  }
}
const w = new Array<number>(FEATURES.length).fill(0);
const sig = (z: number) => 1 / (1 + Math.exp(-z));
for (let it = 0; it < 4000; it++) {
  const g = new Array<number>(w.length).fill(0);
  X.forEach((x, i) => { const e = sig(x.reduce((s, v, j) => s + v * w[j]!, 0)) - y[i]!; x.forEach((v, j) => { g[j]! += e * v; }); });
  w.forEach((_, j) => {
    w[j]! -= 0.3 * (g[j]! / X.length + 0.002 * w[j]!);
    // Signals may only add risk. Otherwise the model learns that a quiet skill is suspicious,
    // which is an artefact of this corpus and falsely accuses plain, honest skills.
    if (j > 0) w[j] = Math.max(0, w[j]!);
  });
}
// The corpus is half malicious, unlike the real world, so the baseline is set by hand:
// a typical benign skill should score about 10.
const signal = (x: number[]) => x.reduce((s, v, j) => s + (j === 0 ? 0 : v * w[j]!), 0);
const benignSignals = X.filter((_, i) => y[i] === 0).map(signal).sort((a, b) => a - b);
w[0] = Math.log(0.1 / 0.9) - benignSignals[Math.floor(benignSignals.length / 2)]!;
const p = X.map((x) => sig(x.reduce((s, v, j) => s + v * w[j]!, 0)));
const mal = p.filter((_, i) => y[i] === 1).sort((a, b) => a - b), ben = p.filter((_, i) => y[i] === 0).sort((a, b) => a - b);
// quiet keeps nearly all malicious above it. Raising on statistics alone stays off: see above.
const quiet = mal[Math.floor(mal.length * 0.03)]!, raise = 1.01;
console.log(`benign median ${ben[Math.floor(ben.length / 2)]!.toFixed(3)}, malicious median ${mal[Math.floor(mal.length / 2)]!.toFixed(3)}`);
writeFileSync("src/core/scan/weights.json", JSON.stringify({ weights: Object.fromEntries(FEATURES.map((k, i) => [k, Number(w[i]!.toFixed(4))])), quiet: Number(quiet.toFixed(4)), raise: Number(raise.toFixed(4)) }, null, 2) + "\n");
console.log(`trained on ${X.length}: quiet=${quiet.toFixed(3)} raise=${raise.toFixed(3)}`);
