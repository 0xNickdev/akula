import type Database from "better-sqlite3";
import { bundleFromUpload, IngestError } from "@/core/ingest/bundle";
import { bundleFromRepo, fetchRepo, findSkills, parseGithubUrl } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import { configuredModelIds, createClient } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { generateSuite } from "@/core/eval/generate";
import { runEval } from "@/core/eval/runner";
import { auditText } from "@/core/audit/llmAudit";
import { bundleOf, jobProgress, latestSuite, refreshReport, saveAudit, saveEval, saveScan, saveSuite, saveVersion, type Job } from "@/db/repo";
import type { SkillBundle } from "@/core/types";

export type IngestPayload =
  | { kind: "github"; url: string; path?: string }
  | { kind: "upload"; files: { path: string; content: string }[] };

async function store(d: Database.Database, bundle: SkillBundle) {
  const v = saveVersion(d, bundle);
  saveScan(d, v.versionId, await deepScan(bundle));
  refreshReport(d, v.versionId);
  return v;
}

export async function ingest(d: Database.Database, job: Job) {
  const p = JSON.parse(job.payload) as IngestPayload;
  if (p.kind === "upload") return { slug: (await store(d, bundleFromUpload(p.files))).slug };

  jobProgress(d, job.id, "Downloading repository");
  const ref = parseGithubUrl(p.url);
  const archive = await fetchRepo(ref);
  const found = findSkills(archive.files, p.path ?? ref.path);
  if (found.length === 0) throw new IngestError("No SKILL.md found in the repository");
  if (found.length > 1 && !p.path) return { candidates: found.slice(0, 100) };
  jobProgress(d, job.id, "Checking files");
  return { slug: (await store(d, bundleFromRepo(ref, archive, found[0]!))).slug };
}

export interface EvalPayload { versionId: number; skillId: number; reps?: number; models?: string[] }

export async function evaluate(d: Database.Database, job: Job) {
  const p = JSON.parse(job.payload) as EvalPayload;
  const ids = p.models?.length ? p.models : configuredModelIds();
  if (ids.length === 0) throw new Error("No models configured: set the API keys and AKULA_EVAL_MODELS in .env");
  const clients = ids.map((id) => createClient(id));
  const bundle = bundleOf(d, p.versionId);
  const sandbox = createSandbox();
  const ready = await sandbox.available();
  if (!ready.ok) throw new Error(ready.reason ?? "Sandbox unavailable");

  let suite = latestSuite(d, p.skillId);
  if (!suite) {
    jobProgress(d, job.id, "Generating tasks");
    suite = (await generateSuite(bundle, clients[0]!)).suite;
    saveSuite(d, p.skillId, suite);
  }
  const result = await runEval({
    bundle, suite, clients, sandbox, reps: p.reps ?? 3,
    tokenBudget: Number(process.env.AKULA_TOKEN_BUDGET || 5_000_000),
    onProgress: (done, total) => jobProgress(d, job.id, `Runs: ${done} of ${total}`),
  });
  saveEval(d, p.versionId, result);
  refreshReport(d, p.versionId);
  return { tokensUsed: result.tokensUsed, complete: result.complete };
}

export async function audit(d: Database.Database, job: Job) {
  const p = JSON.parse(job.payload) as { versionId: number };
  const bundle = bundleOf(d, p.versionId);
  const ids = configuredModelIds();
  if (ids.length === 0) throw new Error("No models configured");
  for (const id of ids) {
    const { tokens: _tokens, ...note } = await auditText(bundle, createClient(id));
    saveAudit(d, p.versionId, note);
  }
  refreshReport(d, p.versionId);
  return { models: ids.length };
}

export const HANDLERS: Record<string, (d: Database.Database, j: Job) => Promise<unknown>> = { ingest, eval: evaluate, audit };
