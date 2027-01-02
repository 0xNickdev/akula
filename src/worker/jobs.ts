import type Database from "better-sqlite3";
import { bundleFromUpload, IngestError } from "@/core/ingest/bundle";
import { bundleFromRepo, fetchRepo, findSkills, parseGithubUrl } from "@/core/ingest/github";
import { deepScan } from "@/core/scan/deep";
import { detonate } from "@/core/scan/detonate";
import { statusOf } from "@/core/scan/scan";
import { configuredModelIds, costUsd, createClient } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { generateSuite } from "@/core/eval/generate";
import { runEval } from "@/core/eval/runner";
import { AnthropicVisualJudge, visualJudgeEnabled } from "@/core/eval/judge";
import { auditText } from "@/core/audit/llmAudit";
import { bundleOf, jobProgress, requestMeasurement, latestSuite, refreshReport, saveAudit, saveEval, saveScan, saveSuite, saveVersion, type Job } from "@/db/repo";
import type { EvalResult, ScanResult, SkillBundle } from "@/core/types";

export type IngestPayload =
  | { kind: "github"; url: string; path?: string }
  | { kind: "upload"; files: { path: string; content: string }[] };

/** Reviewer models are opt-in, because every review spends money. */
function reviewers() {
  if (process.env.AKULA_LLM_REVIEW !== "1") return undefined;
  const ids = configuredModelIds().slice(0, 3);
  return ids.length ? ids.map((id) => createClient(id)) : undefined;
}

async function store(d: Database.Database, bundle: SkillBundle, client: string | null) {
  const v = saveVersion(d, bundle);
  const fallback = process.env.AKULA_REVIEW_FALLBACK;
  saveScan(d, v.versionId, await deepScan(bundle, { reviewers: reviewers(), ...(fallback ? { fallback: createClient(fallback) } : {}) }));
  refreshReport(d, v.versionId);
  // The effect is measured on the eval host. Here the request only joins the queue.
  // "paused" records the request without anything running it, so no checked skill is lost.
  if (process.env.AKULA_AUTO_MEASURE === "1" || process.env.AKULA_AUTO_MEASURE === "paused") requestMeasurement(d, v.versionId, client, Number(process.env.AKULA_MEASURE_PER_DAY || 10));
  return v;
}

export async function ingest(d: Database.Database, job: Job) {
  const p = JSON.parse(job.payload) as IngestPayload;
  const client = job.client ?? null;
  if (p.kind === "upload") return { slug: (await store(d, bundleFromUpload(p.files), client)).slug };

  jobProgress(d, job.id, "Downloading repository");
  const ref = parseGithubUrl(p.url);
  const archive = await fetchRepo(ref);
  const found = findSkills(archive.files, p.path ?? ref.path);
  if (found.length === 0) throw new IngestError("No SKILL.md found in the repository");
  if (found.length > 1 && !p.path) return { candidates: found.slice(0, 100) };
  jobProgress(d, job.id, "Checking files");
  return { slug: (await store(d, bundleFromRepo(ref, archive, found[0]!), client)).slug };
}

export interface EvalPayload { versionId: number; skillId: number; reps?: number; models?: string[] }

/** Adding models to a measured skill keeps the earlier models, but only when they ran the same tasks. */
export function withEarlierModels(d: Database.Database, versionId: number, r: EvalResult): EvalResult {
  const rows = d.prepare("SELECT result FROM eval_runs WHERE version_id = ? ORDER BY id DESC").all(versionId) as { result: string }[];
  const prev = rows.map((x) => JSON.parse(x.result) as EvalResult).find((x) => x.complete && x.suiteId === r.suiteId && x.reps === r.reps);
  if (!prev) return r;
  const added = new Set(r.effects.map((e) => e.model));
  return {
    ...r,
    complete: r.complete && prev.complete,
    effects: [...prev.effects.filter((e) => !added.has(e.model)), ...r.effects],
    examples: [...prev.examples.filter((e) => !added.has(e.model)), ...r.examples].slice(0, 24),
    tokensUsed: prev.tokensUsed + r.tokensUsed,
  };
}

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
    suite = (await generateSuite(bundle, clients[0]!, 8, 3, sandbox)).suite;
    saveSuite(d, p.skillId, suite);
  }
  const result = await runEval({
    bundle, suite, clients, sandbox, reps: p.reps ?? 3,
    tokenBudget: Number(process.env.AKULA_TOKEN_BUDGET || 5_000_000),
    price: costUsd,
    ...(process.env.AKULA_USD_BUDGET ? { usdBudget: Number(process.env.AKULA_USD_BUDGET) } : {}),
    onProgress: (done, total) => jobProgress(d, job.id, `Runs: ${done} of ${total}`),
    // Off unless AKULA_VISUAL_JUDGE=1. A model opinion on screenshots, reported apart from the verdict.
    ...(visualJudgeEnabled() ? { visualJudge: new AnthropicVisualJudge(process.env.AKULA_VISUAL_JUDGE_MODEL || undefined) } : {}),
    ...(process.env.AKULA_SHOTS_DIR ? { keepShotsDir: process.env.AKULA_SHOTS_DIR } : {}),
  });
  const merged = p.models?.length ? withEarlierModels(d, p.versionId, result) : result;
  saveEval(d, p.versionId, merged);
  refreshReport(d, p.versionId);
  return { tokensUsed: result.tokensUsed, costUsd: result.costUsd, complete: result.complete, stoppedReason: result.stoppedReason };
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

export async function detonation(d: Database.Database, job: Job) {
  const p = JSON.parse(job.payload) as { versionId: number };
  return runDetonation(d, p.versionId);
}

/** Merges observed behaviour into the stored scan, so the report and verdict reflect it. */
export async function runDetonation(d: Database.Database, versionId: number) {
  const row = d.prepare("SELECT result FROM scans WHERE version_id = ?").get(versionId) as { result: string };
  const scan = JSON.parse(row.result) as ScanResult;
  const r = await detonate(bundleOf(d, versionId), createSandbox());
  const findings = [...scan.findings.filter((f) => !f.rule.startsWith("dyn-")), ...r.findings];
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  saveScan(d, versionId, { ...scan, findings, counts, status: statusOf(counts), detonation: { ran: r.ran, sandbox: r.sandbox } });
  refreshReport(d, versionId);
  return { ran: r.ran, findings: r.findings.length };
}

export const HANDLERS: Record<string, (d: Database.Database, j: Job) => Promise<unknown>> = { ingest, eval: evaluate, audit, detonate: detonation };
