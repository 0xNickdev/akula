#!/usr/bin/env node
// Akula verify: checks installed agent skills against published reports.
// Only a sha256 of each skill leaves this machine. No file contents are sent. No dependencies.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = (process.env.AKULA_URL || "https://akula-production.up.railway.app").replace(/\/$/, "");
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv", "vendor", ".DS_Store"]);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

function walk(dir, root = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const full = join(dir, e.name);
    const path = relative(root, full).split(sep).join("/");
    if (e.isSymbolicLink()) out.push({ path, sha: sha256(""), link: readlinkSync(full) });
    else if (e.isDirectory()) walk(full, root, out);
    else if (e.isFile()) out.push({ path, sha: sha256(readFileSync(full)), link: "" });
  }
  return out;
}

/** The same hash Akula binds a report to. */
export function hashSkill(dir) {
  const files = walk(dir).sort((a, b) => a.path.localeCompare(b.path));
  return sha256(files.map((f) => `${f.path}\0${f.sha}\0${f.link}`).join("\n"));
}

function findSkills(roots) {
  const found = [];
  for (const root of roots) {
    if (!existsSync(root) || !lstatSync(root).isDirectory()) continue;
    if (existsSync(join(root, "SKILL.md"))) { found.push(root); continue; }
    for (const e of readdirSync(root, { withFileTypes: true })) {
      const dir = join(root, e.name);
      if ((e.isDirectory() || e.isSymbolicLink()) && existsSync(join(dir, "SKILL.md"))) found.push(dir);
    }
  }
  return found;
}

const LABEL = { use: "use", caution: "use with caution", avoid: "DO NOT USE", unmeasured: "scanned, effect not measured" };

async function main() {
  const args = process.argv.slice(2);
  const quiet = args.includes("--quiet");
  const paths = args.filter((a) => !a.startsWith("--") && a !== "verify");
  const roots = paths.length ? paths : [join(homedir(), ".claude", "skills"), join(process.cwd(), ".claude", "skills")];
  const skills = findSkills(roots);
  if (skills.length === 0) { if (!quiet) console.log("No skills found."); return; }

  let avoid = 0, unknown = 0, failed = 0;
  for (const dir of skills) {
    const name = dir.split(sep).pop();
    let line;
    try {
      const res = await fetch(`${SITE}/api/verify/${hashSkill(dir)}`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const r = await res.json();
      if (!r.known) { unknown++; line = `? ${name}: this exact version has not been checked. Submit it at ${SITE}/submit`; }
      else {
        if (r.recommendation === "avoid") avoid++;
        line = `${r.recommendation === "avoid" ? "!" : "-"} ${name}: ${LABEL[r.recommendation] ?? "no verdict"}. ${SITE}${r.path}`;
      }
    } catch (e) {
      failed++;
      line = `? ${name}: could not reach Akula (${e.message})`;
    }
    if (!quiet || !line.startsWith("-")) console.log(line);
  }
  if (!quiet) console.log(`\n${skills.length} skills, ${avoid} to avoid, ${unknown} not checked${failed ? `, ${failed} failed` : ""}. No result does not mean a skill is safe.`);
  process.exitCode = avoid > 0 ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
