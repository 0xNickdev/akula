import "@/core/env";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { db } from "@/db";
import { bundleFromRepo, fetchRepo, findSkills, parseGithubUrl } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import { riskyPairs } from "@/core/scan/composition";
import type { Capability } from "@/core/scan/flow";
import type { ScanResult } from "@/core/types";
import { runDetonation } from "@/worker/jobs";
import { configuredModelIds } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { SuiteSchema } from "@/core/eval/suite";
import { bundleOf, getSkill, enqueue, refreshReport, saveScan, saveSuite, saveVersion, setPublished } from "@/db/repo";

const SEED: { url: string; only?: string[] }[] = [
  { url: "https://github.com/anthropics/skills", only: ["skills/frontend-design/SKILL.md", "skills/pdf/SKILL.md", "skills/docx/SKILL.md", "skills/xlsx/SKILL.md", "skills/pptx/SKILL.md", "skills/skill-creator/SKILL.md", "skills/webapp-testing/SKILL.md", "skills/mcp-builder/SKILL.md", "skills/canvas-design/SKILL.md", "skills/brand-guidelines/SKILL.md"] },
  { url: "https://github.com/pbakaus/impeccable" },
  { url: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill" },
  { url: "https://github.com/obra/superpowers" },
];
const PER_REPO = 12;

async function addRepo(url: string, only?: string[]) {
  const ref = parseGithubUrl(url);
  const archive = await fetchRepo(ref);
  const all = findSkills(archive.files, ref.path);
  // Repositories often copy one skill into a folder per agent; keep the shallowest copy of each name.
  const seen = new Set<string>();
  const distinct = all.filter((p) => {
    const name = bundleFromRepo(ref, archive, p).name.toLowerCase();
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  const picked = only ? distinct.filter((p) => only.includes(p)) : distinct.slice(0, PER_REPO);
  const d = db();
  for (const path of picked) {
    const bundle = bundleFromRepo(ref, archive, path);
    const v = saveVersion(d, bundle);
    const scan = await deepScan(bundle);
    saveScan(d, v.versionId, scan);
    refreshReport(d, v.versionId);
    setPublished(d, v.slug, true);
    console.log(`${scan.status.padEnd(5)} ${bundle.name}  (${scan.counts.critical}c ${scan.counts.high}h ${scan.counts.medium}m)  ${v.slug}`);
  }
}

const [cmd, ...args] = process.argv.slice(2);

async function main() {
  switch (cmd) {
    case "seed":
      for (const s of SEED) {
        try { await addRepo(s.url, s.only); } catch (e) { console.error(`Skipping ${s.url}: ${(e as Error).message}`); }
      }
      break;
    case "add": await addRepo(args[0]!); break;
    case "rescan": {
      const d = db();
      const rows = d.prepare("SELECT latest_version_id v FROM skills WHERE latest_version_id IS NOT NULL").all() as { v: number }[];
      for (const { v } of rows) {
        saveScan(d, v, await deepScan(bundleOf(d, v)));
        refreshReport(d, v);
      }
      console.log(`Rescanned: ${rows.length}`);
      break;
    }
    case "publish": case "unpublish":
      console.log(setPublished(db(), args[0]!, cmd === "publish") ? "done" : "not found");
      break;
    case "suite": {
      const s = getSkill(db(), args[0]!);
      if (!s) throw new Error("Skill not found");
      const parsed = SuiteSchema.parse(JSON.parse(readFileSync(args[1]!, "utf8")));
      saveSuite(db(), s.id, { id: randomUUID(), origin: "human", reviewed: true, tasks: parsed.tasks });
      console.log(`Suite saved: ${parsed.tasks.length} tasks`);
      break;
    }
    case "eval": {
      const s = getSkill(db(), args[0]!);
      if (!s?.latest_version_id) throw new Error("Skill not found");
      const reps = Number(args[1] ?? 3);
      console.log(`Job: ${enqueue(db(), "eval", { versionId: s.latest_version_id, skillId: s.id, reps })}. A running worker is required.`);
      break;
    }
    case "detonate": {
      const s = getSkill(db(), args[0]!);
      if (!s?.latest_version_id) throw new Error("Skill not found");
      console.log(JSON.stringify(await runDetonation(db(), s.latest_version_id)));
      break;
    }
    case "composition": {
      const rows = db().prepare(`SELECT s.slug, s.name, sc.result FROM skills s JOIN scans sc ON sc.version_id = s.latest_version_id WHERE s.published = 1`).all() as { slug: string; name: string; result: string }[];
      const pairs = riskyPairs(rows.map((r) => {
        const scan = JSON.parse(r.result) as ScanResult;
        return { slug: r.slug, name: r.name, caps: (scan.capabilities ?? []) as Capability[], artifacts: scan.artifacts ?? [] };
      }));
      console.log(pairs.length ? pairs.map((p) => `${p.a} + ${p.b} via ${p.artifact}: ${p.why}`).join("\n") : `No risky pairs among ${rows.length} skills.`);
      break;
    }
    case "doctor": {
      const sandbox = createSandbox();
      const ready = await sandbox.available();
      console.log(`Sandbox ${sandbox.kind}: ${ready.ok ? "ready" : ready.reason}`);
      const models = configuredModelIds();
      console.log(`Models: ${models.length ? models.join(", ") : "not configured"}`);
      console.log(`Admin token: ${process.env.AKULA_ADMIN_TOKEN ? "set" : "not set"}`);
      break;
    }
    default:
      console.log("Commands: seed | add <url> | publish <slug> | unpublish <slug> | suite <slug> <file.json> | eval <slug> [reps] | detonate <slug> | composition | doctor");
  }
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
