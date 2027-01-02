import type Database from "better-sqlite3";
import { createClient, costUsd } from "@/core/eval/models";
import { createSandbox } from "@/core/eval/sandbox";
import { generateSuite } from "@/core/eval/generate";
import { runEval } from "@/core/eval/runner";
import { latestSuite, saveEval, saveSuite, saveVersion } from "@/db/repo";
import type { EvalResult, SkillBundle } from "@/core/types";

/**
 * Runs on the eval host. Takes queued measurements from the site, measures them in the sandbox
 * and sends the result back. Spending is capped per run and per calendar month, in US dollars.
 */
export interface MeasureConfig {
  site: string; token: string;
  models: string[]; suiteModel: string;
  monthlyUsd: number; runUsd: number; reps: number; concurrency: number;
  /** Measurements that run at the same time. */
  slots: number;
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
    slots: Math.max(1, Number(env.AKULA_MEASURE_SLOTS || 1)),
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

/** A tiny request per model. A provider that is down or out of credit is left out instead of failing every run. */
export async function liveModels(models: string[], log = console.log): Promise<string[]> {
  const ok: string[] = [];
  for (const m of models) {
    try {
      await createClient(m).complete("Reply with the word ok.", "ok");
      ok.push(m);
    } catch (e) {
      log(`[measure] ${m} unavailable: ${String((e as Error).message).split("\n")[0]!.slice(0, 160)}`);
    }
  }
  return ok;
}

let live: { at: number; models: string[] } | null = null;
/** Money set aside by measurements still running, so parallel runs cannot overspend the month together. */
let reserved = 0;

export async function measureOnce(d: Database.Database, c: MeasureConfig, log = console.log): Promise<"empty" | "budget" | "done" | "failed"> {
  const budget = allowance(c, spentThisMonth(d) + reserved);
  if (budget <= 0) return "budget";
  // Checked at most every ten minutes, so an idle queue does not keep calling the providers.
  if (!live || Date.now() - live.at > 10 * 60_000) live = { at: Date.now(), models: await liveModels(c.models, log) };
  const models = live.models;
  if (models.length === 0) return "budget";
  const res = await api(c, "/api/measure/claim");
  if (res.status === 204) return "empty";
  if (!res.ok) throw new Error(`Claim failed: ${res.status} ${await res.text()}`);
  const job = (await res.json()) as Claim;
  reserved += budget;
  const report = (u: { progress: string } | { error: string }) => api(c, `/api/measure/${job.id}`, u).catch(() => undefined);
  let spent = 0;
  try {
    const v = saveVersion(d, job.bundle);
    let suite = latestSuite(d, v.skillId);
    if (!suite) {
      await report({ progress: "Writing tasks" });
      const writer = models.includes(c.suiteModel) ? c.suiteModel : models[0]!;
      const g = await generateSuite(job.bundle, createClient(writer), 8, 3, createSandbox());
      // Generation tokens are not split by direction, so they are priced as output: the dearer side.
      spent += costUsd(writer, 0, g.tokens);
      if (g.suite.tasks.filter((t) => t.kind === "target").length < 3) throw new Error("Could not write enough gradable tasks for this skill.");
      suite = g.suite;
      saveSuite(d, v.skillId, suite);
    }
    let last = 0;
    const result: EvalResult = await runEval({
      bundle: job.bundle, suite, clients: models.map((m) => createClient(m)), sandbox: createSandbox(),
      reps: c.reps, concurrency: c.concurrency, tokenBudget: 50_000_000,
      usdBudget: Math.max(0.05, budget - spent), price: costUsd,
      onProgress: (done, total) => {
        if (Date.now() - last < 15_000 && done < total) return;
        last = Date.now();
        void report({ progress: `runs ${done} of ${total}` });
      },
    });
    spent += result.costUsd ?? 0;
    // Kept here so a failed upload can be resent without paying again. The report itself is built on the site,
    // which holds the security scan; this host has none for submitted skills.
    saveEval(d, v.versionId, result);
    const usable = result.effects.filter((e) => e.trials > 0 && e.erroredTrials / e.trials <= 0.2);
    if (usable.length === 0) {
      const cause = result.effects.flatMap((e) => e.notes).find((n) => n.startsWith("Most common failure")) ?? "";
      await report({ error: `Most runs failed, so nothing was published. ${cause}`.slice(0, 280) });
      log(`[measure] ${job.bundleHash.slice(0, 12)} unusable, $${spent.toFixed(2)}: ${cause}`);
      return "failed";
    }
    if (!result.complete) {
      await report({ error: `Stopped before the end: ${result.stoppedReason ?? "reason unknown"}.` });
      log(`[measure] ${job.bundleHash.slice(0, 12)} incomplete, $${spent.toFixed(2)}`);
      return "failed";
    }
    // Trials and their action logs stay on this host, for debugging; the site gets the summary only.
    const { trials: _trials, ...published } = result;
    const push = await api(c, "/api/evals", { bundleHash: job.bundleHash, result: published });
    if (!push.ok) throw new Error(`Publishing failed: ${push.status} ${(await push.text()).slice(0, 200)}`);
    log(`[measure] ${job.bundleHash.slice(0, 12)} done, $${spent.toFixed(2)}`);
    return "done";
  } catch (e) {
    live = null; // a provider may have gone down mid-run: check again before the next one
    await report({ error: (e as Error).message.slice(0, 280) });
    log(`[measure] ${job.bundleHash.slice(0, 12)} failed: ${(e as Error).message}`);
    return "failed";
  } finally {
    reserved -= budget;
    addSpend(d, spent);
  }
}

export async function measureLoop(d: Database.Database, c: MeasureConfig, stop: () => boolean) {
  console.log(`[measure] started: ${c.models.join(", ")}; ${c.slots} at a time; $${c.monthlyUsd}/month, $${c.runUsd}/run; spent this month $${spentThisMonth(d).toFixed(2)}`);
  // Whatever this host was measuring before a restart was cut off: put it back in line before taking new work.
  try {
    const r = await api(c, "/api/measure/release");
    if (r.ok) console.log(`[measure] released after restart: ${((await r.json()) as { released: number }).released}`);
  } catch (e) { console.error("[measure] release failed:", (e as Error).message); }
  // Slots start a few seconds apart so they do not claim and check providers in the same instant.
  await Promise.all(Array.from({ length: c.slots }, async (_, i) => {
    for (let t = 0; t < i * 5000 && !stop(); t += 1000) await new Promise((r) => setTimeout(r, 1000));
    await slot(d, c, stop);
  }));
}

async function slot(d: Database.Database, c: MeasureConfig, stop: () => boolean) {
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
