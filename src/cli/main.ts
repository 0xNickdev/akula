import "@/core/env";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { db } from "@/db";
import { bundleFromRepo, fetchRepo, findSkills, parseGithubUrl } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import { riskyPairs } from "@/core/scan/composition";
import type { Capability } from "@/core/scan/flow";
import type { EvalResult, ScanResult } from "@/core/types";
import { runDetonation } from "@/worker/jobs";
import { measureConfig, measureLoop, spentThisMonth } from "@/worker/measure";
import { configuredModelIds } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { SuiteSchema, type Task } from "@/core/eval/suite";
import { bundleOf, getSkill, enqueue, refreshReport, saveScan, saveSuite, saveVersion, setPublished, trialsOf } from "@/db/repo";
import { formatActions } from "@/core/eval/actions";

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
      // A draft is not written by a person, so the report must keep saying that nobody reviewed it.
      const draft = args.includes("--draft");
      saveSuite(db(), s.id, { id: randomUUID(), origin: draft ? "generated" : "human", reviewed: !draft, tasks: parsed.tasks });
      console.log(`Suite saved: ${parsed.tasks.length} tasks${draft ? " (draft, not reviewed)" : ""}`);
      break;
    }
    case "eval": {
      const s = getSkill(db(), args[0]!);
      if (!s?.latest_version_id) throw new Error("Skill not found");
      const reps = Number(args[1] ?? 3);
      const models = args[2]?.split(",").filter(Boolean);
      console.log(`Job: ${enqueue(db(), "eval", { versionId: s.latest_version_id, skillId: s.id, reps, ...(models ? { models } : {}) })}. A running worker is required.`);
      break;
    }
    case "push": {
      const s = getSkill(db(), args[0]!);
      if (!s?.latest_version_id || !s.bundle_hash) throw new Error("Skill not found");
      const row = db().prepare("SELECT result FROM eval_runs WHERE version_id = ? ORDER BY id DESC LIMIT 1").get(s.latest_version_id) as { result: string } | undefined;
      if (!row) throw new Error("This skill has no eval result");
      const result = JSON.parse(row.result) as EvalResult;
      if (!result.complete) throw new Error(`The latest run did not finish: ${result.stoppedReason ?? "reason unknown"}. It was not published.`);
      const suite = db().prepare("SELECT tasks FROM suites WHERE id = ?").get(result.suiteId) as { tasks: string } | undefined;
      if (!result.tasks && suite) result.tasks = (JSON.parse(suite.tasks) as Task[]).map(({ id, kind, prompt }) => ({ id, kind, prompt }));
      const site = process.env.AKULA_SITE_URL, token = process.env.AKULA_ADMIN_TOKEN;
      if (!site || !token) throw new Error("Set AKULA_SITE_URL and AKULA_ADMIN_TOKEN");
      const res = await fetch(`${site.replace(/\/$/, "")}/api/evals`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ bundleHash: s.bundle_hash, result }),
      });
      console.log(`${res.status} ${await res.text()}`);
      if (!res.ok) process.exit(1);
      break;
    }
    case "trials": {
      // What each trial of the newest run did: checks that failed, the process result and the action log.
      const s = getSkill(db(), args[0]!);
      if (!s?.latest_version_id) throw new Error("Skill not found");
      const run = args.find((a) => a.startsWith("--run="))?.slice(6);
      const got = trialsOf(db(), s.latest_version_id, { ...(run ? { runId: Number(run) } : {}), ...(args[1] && !args[1].startsWith("--") ? { taskId: args[1] } : {}) });
      if (!got) throw new Error("This skill has no eval run");
      if (!got.trials.length) console.log(`Run ${got.runId} has no stored trials (it ran before trials were kept).`);
      for (const t of got.trials) {
        console.log(`\n${t.taskId}  ${t.model}  ${t.arm} #${t.rep + 1}  ${t.errored ? `errored (${t.error ?? t.stop})` : t.passed ? "passed" : "failed"}${t.process === undefined ? "" : `  process ${t.process ? "held" : "did not hold"}`}  stop=${t.stop} tokens=${t.tokens}`);
        for (const f of [...(t.failures ?? []), ...(t.processFailures ?? [])]) console.log(`  ! ${f}`);
        if (args.includes("--actions")) for (const line of formatActions(t.actions ?? [])) console.log(`  ${line}`);
      }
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
    case "measure": {
      // Long-running: takes queued measurements from the site until stopped.
      let stopping = false;
      for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { stopping = true; });
      await measureLoop(db(), measureConfig(), () => stopping);
      break;
    }
    case "spend":
      console.log(`Spent this month: $${spentThisMonth(db()).toFixed(2)}`);
      break;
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
      console.log("Commands: seed | add <url> | publish <slug> | unpublish <slug> | suite <slug> <file.json> [--draft] | eval <slug> [reps] [provider:model,...] | push <slug> | trials <slug> [task] [--actions] [--run=<id>] | detonate <slug> | composition | doctor");
  }
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
