import type Database from "better-sqlite3";
import { createClient, costUsd } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { generateSuite } from "@/core/eval/generate";
import { runEval } from "@/core/eval/runner";
import { latestSuite, refreshReport, saveEval, saveSuite, saveVersion } from "@/db/repo";
import type { EvalResult, SkillBundle } from "@/core/types";

/**
 * Runs on the eval host. Takes queued measurements from the site, measures them in the sandbox
 * and sends the result back. Spending is capped per run and per calendar month, in US dollars.
 */
export interface MeasureConfig {
  site: string; token: string;
  models: string[]; suiteModel: string;
  monthlyUsd: number; runUsd: number; reps: number; concurrency: number;
}

export function measureConfig(env: NodeJS.ProcessEnv = process.env): MeasureConfig {
  const site = env.AKULA_SITE_URL, token = env.AKULA_ADMIN_TOKEN;
  if (!site || !token) throw new Error("Set AKULA_SITE_URL and AKULA_ADMIN_TOKEN");
  const models = (env.AKULA_MEASURE_MODELS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (models.length === 0) throw new Error("Set AKULA_MEASURE_MODELS");
  return {
    site: site.replace(/\/$/, ""), token, models,
    suiteModel: env.AKULA_SUITE_MODEL || models[0]!,
    monthlyUsd: Number(env.AKULA_MONTHLY_USD || 60),
    runUsd: Number(env.AKULA_RUN_USD || 5),
    reps: Number(env.AKULA_MEASURE_REPS || 3),
    concurrency: Number(env.AKULA_MEASURE_CONCURRENCY || 4),
  };
}

const month = (t = new Date()) => t.toISOString().slice(0, 7);

export function spentThisMonth(d: Database.Database): number {
  d.exec("CREATE TABLE IF NOT EXISTS spend (month TEXT PRIMARY KEY, usd REAL NOT NULL)");
  return (d.prepare("SELECT usd FROM spend WHERE month = ?").get(month()) as { usd: number } | undefined)?.usd ?? 0;
}

export function addSpend(d: Database.Database, usd: number) {
  d.exec("CREATE TABLE IF NOT EXISTS spend (month TEXT PRIMARY KEY, usd REAL NOT NULL)");
  d.prepare("INSERT INTO spend (month, usd) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET usd = usd + excluded.usd").run(month(), usd);
}

/** How much the next run may spend. Zero means wait for next month. */
export function allowance(c: MeasureConfig, spent: number): number {
  const left = c.monthlyUsd - spent;
  return left >= Math.min(1, c.runUsd) ? Math.min(c.runUsd, left) : 0;
}

interface Claim { id: string; bundleHash: string; attempt: number; bundle: SkillBundle }

async function api(c: MeasureConfig, path: string, body?: unknown): Promise<Response> {
  return fetch(`${c.site}${path}`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${c.token}` },
    body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(30_000),
  });
}

export async function measureOnce(d: Database.Database, c: MeasureConfig, log = console.log): Promise<"empty" | "budget" | "done" | "failed"> {
  const budget = allowance(c, spentThisMonth(d));
  if (budget <= 0) return "budget";
  const res = await api(c, "/api/measure/claim");
  if (res.status === 204) return "empty";
  if (!res.ok) throw new Error(`Claim failed: ${res.status} ${await res.text()}`);
  const job = (await res.json()) as Claim;
  const report = (u: { progress: string } | { error: string }) => api(c, `/api/measure/${job.id}`, u).catch(() => undefined);
  let spent = 0;
  try {
    const v = saveVersion(d, job.bundle);
    let suite = latestSuite(d, v.skillId);
    if (!suite) {
      await report({ progress: "Writing tasks" });
      const g = await generateSuite(job.bundle, createClient(c.suiteModel));
      // Generation tokens are not split by direction, so they are priced as output: the dearer side.
      spent += costUsd(c.suiteModel, 0, g.tokens);
      if (g.suite.tasks.filter((t) => t.kind === "target").length < 3) throw new Error("Could not write enough gradable tasks for this skill.");
      suite = g.suite;
      saveSuite(d, v.skillId, suite);
    }
    let last = 0;
    const result: EvalResult = await runEval({
      bundle: job.bundle, suite, clients: c.models.map((m) => createClient(m)), sandbox: createSandbox(),
      reps: c.reps, concurrency: c.concurrency, tokenBudget: 50_000_000,
      usdBudget: Math.max(0.05, budget - spent), price: costUsd,
      onProgress: (done, total) => {
        if (Date.now() - last < 15_000 && done < total) return;
        last = Date.now();
        void report({ progress: `runs ${done} of ${total}` });
      },
    });
    spent += result.costUsd ?? 0;
    saveEval(d, v.versionId, result);
    refreshReport(d, v.versionId);
    if (!result.complete) {
      await report({ error: `Stopped before the end: ${result.stoppedReason ?? "reason unknown"}.` });
      log(`[measure] ${job.bundleHash.slice(0, 12)} incomplete, $${spent.toFixed(2)}`);
      return "failed";
    }
    const push = await api(c, "/api/evals", { bundleHash: job.bundleHash, result });
    if (!push.ok) throw new Error(`Publishing failed: ${push.status} ${(await push.text()).slice(0, 200)}`);
    log(`[measure] ${job.bundleHash.slice(0, 12)} done, $${spent.toFixed(2)}`);
    return "done";
  } catch (e) {
    await report({ error: (e as Error).message.slice(0, 280) });
    log(`[measure] ${job.bundleHash.slice(0, 12)} failed: ${(e as Error).message}`);
    return "failed";
  } finally {
    addSpend(d, spent);
  }
}

export async function measureLoop(d: Database.Database, c: MeasureConfig, stop: () => boolean) {
  console.log(`[measure] started: ${c.models.join(", ")}; $${c.monthlyUsd}/month, $${c.runUsd}/run; spent this month $${spentThisMonth(d).toFixed(2)}`);
  while (!stop()) {
    let wait = 30_000;
    try {
      const r = await measureOnce(d, c);
      if (r === "done" || r === "failed") wait = 1_000;
      if (r === "budget") wait = 15 * 60_000;
    } catch (e) {
      console.error("[measure]", (e as Error).message);
      wait = 60_000;
    }
    for (let t = 0; t < wait && !stop(); t += 1000) await new Promise((r) => setTimeout(r, 1000));
  }
}
