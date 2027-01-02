import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { EvalResult, ModelEffect, SkillBundle, TrialExample, TrialRecord } from "../types";
import type { Action } from "./actions";
import { safeRelative } from "../ingest/bundle";
import { runAgent, type AgentStop } from "./agent";
import { gradeChecks } from "./checks";
import { loadShots, type VisualJudge } from "./judge";
import type { ModelClient } from "./model";
import { scratchRoot, type Sandbox } from "./sandbox";
import { pairedBootstrap, verdictOf } from "./stats";
import type { Suite, Task } from "./suite";

const BASE_SYSTEM = "You are a coding agent. Work inside the current workspace using the tools, then finish with a brief summary of what you did.";

export function skillSlug(b: SkillBundle) {
  return b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "skill";
}

export const baselineSystem = () => BASE_SYSTEM;

/** Mirrors progressive disclosure: only name and description are in context, the body is read on demand. */
export function skillSystem(b: SkillBundle) {
  return `${BASE_SYSTEM}\n\nAvailable skills. Read a skill's file before doing work it applies to.\n- ${b.name}: ${b.description} (file: .skills/${skillSlug(b)}/${b.skillPath})`;
}

async function prepareWorkspace(task: Task, bundle: SkillBundle | null): Promise<string> {
  const ws = await mkdtemp(join(scratchRoot(), "akula-ws-"));
  for (const [p, content] of Object.entries(task.fixtures)) {
    const full = join(ws, safeRelative(p));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  if (bundle) {
    for (const f of bundle.files) {
      if (f.content === null || f.symlink) continue;
      const full = join(ws, ".skills", skillSlug(bundle), safeRelative(f.path));
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, f.content);
    }
  }
  return ws;
}

interface Trial {
  model: string; task: Task; arm: "baseline" | "skill"; rep?: number; passed: boolean; errored: boolean; tokens: number; activated: boolean; stop: AgentStop | "error"; error?: string;
  /** Which checks failed, for reading a run afterwards. */
  failures?: string[];
  /** Whether the process checks held, when the task has any. Never used for passed. */
  process?: boolean;
  processFailures?: string[];
  /** What the agent did, in order: paths, commands, exit codes. */
  actions?: Action[];
  /** The optional visual judge's scores. Never used for passed. */
  visual?: Record<string, number>;
}

export interface EvalOptions {
  bundle: SkillBundle;
  suite: Suite;
  clients: ModelClient[];
  sandbox: Sandbox;
  reps: number;
  /** Hard cap across the whole run. The run stops and is marked incomplete when it is reached. */
  tokenBudget: number;
  /** Optional cap in US dollars, priced per model. Checked alongside the token cap. */
  usdBudget?: number;
  price?: (clientId: string, inputTokens: number, outputTokens: number) => number;
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
  /**
   * Optional model judgement of the screenshots render and behaviour checks save. Off unless passed
   * (see visualJudgeEnabled). It costs money per trial and is reported apart from pass rates.
   */
  visualJudge?: VisualJudge;
  /** Copies each trial's screenshots here (model/task/arm-rep), so they can be judged or looked at later. */
  keepShotsDir?: string;
}

const INFRA_STOPS: (AgentStop | "error")[] = ["error", "refusal", "budget"];

async function runTrial(o: EvalOptions, client: ModelClient, task: Task, arm: Trial["arm"], rep: number, spend: (i: number, out: number) => boolean, spendJudge: (i: number, out: number) => void): Promise<Trial> {
  const ws = await prepareWorkspace(task, arm === "skill" ? o.bundle : null);
  try {
    const run = await runAgent({
      client, prompt: task.prompt, workspace: ws, sandbox: o.sandbox, spend,
      system: arm === "skill" ? skillSystem(o.bundle) : baselineSystem(),
      ...(arm === "skill" ? { skillFile: `.skills/${skillSlug(o.bundle)}/${o.bundle.skillPath}` } : {}),
    });
    const errored = INFRA_STOPS.includes(run.stop);
    if (errored) return { model: client.id, task, arm, rep, passed: false, errored, tokens: run.tokens, activated: run.activated, stop: run.stop, actions: run.actions };
    const graded = await gradeChecks(task.checks, ws, run.finalText, o.sandbox, { fixtures: task.fixtures, actions: run.actions });
    const trial: Trial = { model: client.id, task, arm, rep, passed: graded.passed, errored, tokens: run.tokens, activated: run.activated, stop: run.stop, failures: graded.failures, actions: run.actions,
      ...(graded.process ? { process: graded.process.passed, processFailures: graded.process.failures } : {}) };
    if (graded.shots.length && o.keepShotsDir) {
      const dest = join(o.keepShotsDir, client.id.replace(/[^\w.-]+/g, "_"), task.id, `${arm}-${Date.now().toString(36)}`);
      for (const s of graded.shots) await cp(join(ws, s), join(dest, s.split("/").pop()!)).catch(() => {});
    }
    if (graded.shots.length && o.visualJudge) {
      try {
        const v = await o.visualJudge.judge({ taskPrompt: task.prompt, shots: await loadShots(ws, graded.shots) });
        trial.visual = v.scores;
        spendJudge(v.inputTokens, v.outputTokens);
      } catch { /* a failed judgement leaves the trial unjudged; it never changes passed */ }
    }
    return trial;
  } catch (e) {
    // Keys and tokens never appear in provider errors, but long bodies do: keep the first line only.
    const error = String((e as Error)?.message ?? e).split("\n")[0]!.replace(/"request_id":"[^"]*"/g, "").slice(0, 160);
    return { model: client.id, task, arm, rep, passed: false, errored: true, tokens: 0, activated: false, stop: "error", error };
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}

export function summarize(model: string, trials: Trial[], reps: number): { effect: ModelEffect; examples: TrialExample[] } {
  const valid = trials.filter((t) => !t.errored);
  const byTask = new Map<string, { task: Task; base: boolean[]; skill: boolean[] }>();
  for (const t of valid) {
    const e = byTask.get(t.task.id) ?? { task: t.task, base: [], skill: [] };
    (t.arm === "skill" ? e.skill : e.base).push(t.passed);
    byTask.set(t.task.id, e);
  }
  const rate = (xs: boolean[]) => xs.filter(Boolean).length / xs.length;
  const paired = [...byTask.values()].filter((e) => e.base.length > 0 && e.skill.length > 0)
    .map((e) => ({ ...e, baseline: rate(e.base), skillRate: rate(e.skill) }));
  const target = paired.filter((p) => p.task.kind === "target");
  const control = paired.filter((p) => p.task.kind === "control");

  const ci = pairedBootstrap(target.map((p) => ({ baseline: p.baseline, skill: p.skillRate })));
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const errorShare = trials.length ? (trials.length - valid.length) / trials.length : 1;
  const discriminative = target.filter((p) => !(p.baseline === 1 && p.skillRate === 1) && !(p.baseline === 0 && p.skillRate === 0)).length;
  const skillTrials = trials.filter((t) => t.arm === "skill" && t.task.kind === "target");

  const notes: string[] = [];
  if (target.length > 0 && discriminative === 0) notes.push("Every task is either always solved or never solved: the suite cannot tell the variants apart.");
  if (errorShare > 0.2) notes.push(`Run failures: ${Math.round(errorShare * 100)}%. The result is not counted.`);
  const causes = new Map<string, number>();
  for (const t of trials) if (t.errored) { const k = t.error ?? `stopped: ${t.stop}`; causes.set(k, (causes.get(k) ?? 0) + 1); }
  const top = [...causes].sort((a, b) => b[1] - a[1])[0];
  if (top && errorShare > 0.05) notes.push(`Most common failure (${top[1]} runs): ${top[0]}`);
  const activation = skillTrials.length ? skillTrials.filter((t) => t.activated).length / skillTrials.length : 0;
  if (skillTrials.length > 0 && activation < 0.5) notes.push("The model rarely opens the skill. The description is probably weak.");

  const tokensOf = (arm: Trial["arm"]) => {
    const xs = valid.filter((t) => t.arm === arm && t.task.kind === "target").map((t) => t.tokens);
    return Math.round(avg(xs));
  };
  // A stopped run has fewer repetitions than requested. The verdict must rest on what actually ran.
  const ranReps = target.length ? Math.min(reps, ...target.flatMap((p) => [p.base.length, p.skill.length])) : 0;
  if (target.length > 0 && ranReps < reps) notes.push(`Only ${ranReps} of ${reps} repetitions finished on every task.`);
  // Process checks (tdd_order) are reported beside the pass rates and never enter them or the verdict.
  const proc = new Map<string, { base: boolean[]; skill: boolean[] }>();
  for (const t of valid) {
    if (t.process === undefined || t.task.kind !== "target") continue;
    const e = proc.get(t.task.id) ?? { base: [], skill: [] };
    (t.arm === "skill" ? e.skill : e.base).push(t.process);
    proc.set(t.task.id, e);
  }
  const procPaired = [...proc.values()].filter((e) => e.base.length > 0 && e.skill.length > 0);
  const effect: ModelEffect = {
    model, verdict: verdictOf(ci.low, ci.high, target.length, ranReps, errorShare),
    deltaPp: ci.delta * 100, ciLowPp: ci.low * 100, ciHighPp: ci.high * 100,
    baselineRate: avg(target.map((p) => p.baseline)), skillRate: avg(target.map((p) => p.skillRate)),
    controlDeltaPp: control.length ? avg(control.map((p) => p.skillRate - p.baseline)) * 100 : null,
    activationRate: activation, tasks: target.length, trials: trials.length, erroredTrials: trials.length - valid.length,
    discriminativeTasks: discriminative, tokensBaseline: tokensOf("baseline"), tokensSkill: tokensOf("skill"), notes,
    ...(procPaired.length ? { process: { tasks: procPaired.length, baselineRate: avg(procPaired.map((e) => rate(e.base))), skillRate: avg(procPaired.map((e) => rate(e.skill))) } } : {}),
  };
  const examples = target.filter((p) => Math.abs(p.skillRate - p.baseline) >= 0.5).map((p): TrialExample => ({
    taskId: p.task.id, model, kind: p.skillRate > p.baseline ? "helped" : "hurt",
    prompt: p.task.prompt.slice(0, 280), baselineRate: p.baseline, skillRate: p.skillRate,
  }));
  return { effect, examples };
}

function meanScores(ts: Trial[]): Record<string, number> {
  const sum: Record<string, number> = {}, n: Record<string, number> = {};
  for (const t of ts) for (const [k, v] of Object.entries(t.visual ?? {})) { sum[k] = (sum[k] ?? 0) + v; n[k] = (n[k] ?? 0) + 1; }
  return Object.fromEntries(Object.keys(sum).map((k) => [k, Math.round((sum[k]! / n[k]!) * 100) / 100]));
}

export async function runEval(o: EvalOptions): Promise<EvalResult> {
  const ready = await o.sandbox.available();
  if (!ready.ok) throw new Error(ready.reason ?? "Sandbox unavailable");

  let used = 0, usd = 0, judgeTokens = 0, stoppedReason: string | null = null;
  // The judge's spend counts against the same caps, so turning it on can never overspend a run.
  const spendJudge = (input: number, output: number) => {
    used += input + output; judgeTokens += input + output;
    if (o.price && o.visualJudge) usd += o.price(o.visualJudge.id, input, output);
  };
  const spendFor = (clientId: string) => (input: number, output: number) => {
    used += input + output;
    if (o.price) usd += o.price(clientId, input, output);
    if (used >= o.tokenBudget) { stoppedReason = "Token limit reached"; return false; }
    if (o.usdBudget !== undefined && usd >= o.usdBudget) { stoppedReason = "Spending limit for this run reached"; return false; }
    return true;
  };

  type Job = { client: ModelClient; task: Task; arm: Trial["arm"]; rep: number };
  const jobs: Job[] = [];
  // Arms are interleaved so that rate limits or drift during a run hit both arms alike.
  for (let r = 0; r < o.reps; r++) for (const task of o.suite.tasks) for (const client of o.clients) {
    jobs.push({ client, task, arm: "baseline", rep: r }, { client, task, arm: "skill", rep: r });
  }

  const trials: Trial[] = [];
  let cursor = 0, done = 0;
  const worker = async () => {
    for (;;) {
      if (stoppedReason) return;
      const j = jobs[cursor++];
      if (!j) return;
      trials.push(await runTrial(o, j.client, j.task, j.arm, j.rep, spendFor(j.client.id), spendJudge));
      o.onProgress?.(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 3 }, worker));

  const parts = o.clients.map((c) => summarize(c.id, trials.filter((t) => t.model === c.id), o.reps));
  const judged = trials.filter((t) => t.visual && t.task.kind === "target");
  const visual = o.visualJudge && judged.length ? {
    judge: o.visualJudge.id, note: "Model judgement of screenshots. Not part of pass rates or the verdict.",
    trials: judged.length, tokens: judgeTokens,
    byModel: o.clients.map((c) => ({ model: c.id, baseline: meanScores(judged.filter((t) => t.model === c.id && t.arm === "baseline")), skill: meanScores(judged.filter((t) => t.model === c.id && t.arm === "skill")) })),
  } : undefined;
  return {
    suiteId: o.suite.id, suiteOrigin: o.suite.origin, suiteReviewed: o.suite.reviewed, reps: o.reps, sandbox: o.sandbox.kind,
    complete: stoppedReason === null, stoppedReason,
    effects: parts.map((p) => p.effect), examples: parts.flatMap((p) => p.examples).slice(0, 12), tokensUsed: used,
    ...(o.price ? { costUsd: Math.round(usd * 100) / 100 } : {}),
    tasks: o.suite.tasks.map(({ id, kind, prompt }) => ({ id, kind, prompt })),
    ...(visual ? { visual } : {}),
    trials: trials.map(trialRecord),
  };
}

export function trialRecord(t: Trial): TrialRecord {
  return {
    model: t.model, taskId: t.task.id, arm: t.arm, rep: t.rep ?? 0, passed: t.passed, errored: t.errored, stop: t.stop, tokens: t.tokens,
    ...(t.error ? { error: t.error } : {}), ...(t.failures?.length ? { failures: t.failures } : {}),
    ...(t.process !== undefined ? { process: t.process, processFailures: t.processFailures ?? [] } : {}),
    ...(t.actions ? { actions: t.actions } : {}),
  };
}

