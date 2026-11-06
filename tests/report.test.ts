import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildBundle } from "@/core/ingest/bundle";
import { EvalImportSchema } from "@/core/eval/result";
import { tokenMultiple, valueOf } from "@/core/value";
import { buildReport, recommend } from "@/core/report";
import { pairedBootstrap, verdictOf } from "@/core/eval/stats";
import type { EvalResult, ModelEffect, ScanResult } from "@/core/types";

const scan = (status: ScanResult["status"], critical = 0): ScanResult => ({
  engine: "t", status, counts: { critical, high: 0, medium: status === "warn" ? 1 : 0, low: 0, info: 0 }, findings: [],
  permissions: { declaredTools: [], inferredTools: [], hosts: [], envVars: [], binaries: [], scripts: [], hasHooks: false, hasMcp: false },
  coverage: { scanned: 1, total: 1, skipped: [] },
});
const eff = (verdict: ModelEffect["verdict"], o: Partial<ModelEffect> = {}): ModelEffect => ({
  model: "m", verdict, deltaPp: 10, ciLowPp: 2, ciHighPp: 18, baselineRate: 0.4, skillRate: 0.5, controlDeltaPp: 0, activationRate: 0.9,
  tasks: 8, trials: 48, erroredTrials: 0, discriminativeTasks: 5, tokensBaseline: 1, tokensSkill: 1, notes: [], ...o,
});
const run = (effects: ModelEffect[], o: Partial<EvalResult> = {}): EvalResult => ({
  suiteId: "s", suiteOrigin: "human", suiteReviewed: true, reps: 3, sandbox: "docker", complete: true, stoppedReason: null, effects, examples: [], tokensUsed: 1, ...o,
});

describe("recommendation", () => {
  it("never overrides a critical finding with a good delta", () => {
    expect(recommend(scan("fail", 1), run([eff("improves")])).recommendation).toBe("avoid");
  });
  it("calls a clean, unmeasured skill unmeasured, not safe or useful", () => {
    expect(recommend(scan("pass"), null).recommendation).toBe("unmeasured");
  });
  it("needs proven benefit for use", () => {
    expect(recommend(scan("pass"), run([eff("improves")])).recommendation).toBe("use");
    expect(recommend(scan("pass"), run([eff("no_effect")])).recommendation).toBe("caution");
  });
  it("does not trust unreviewed generated suites for use", () => {
    expect(recommend(scan("pass"), run([eff("improves")], { suiteOrigin: "generated", suiteReviewed: false })).recommendation).toBe("caution");
  });
  it("does not trust an incomplete run for use", () => {
    expect(recommend(scan("pass"), run([eff("improves")], { complete: false, stoppedReason: "x" })).recommendation).toBe("caution");
  });
  it("warns when a skill harms one model and rejects it when it harms all", () => {
    expect(recommend(scan("pass"), run([eff("improves"), eff("harms", { model: "b" })])).recommendation).toBe("caution");
    expect(recommend(scan("pass"), run([eff("harms")])).recommendation).toBe("avoid");
  });
  it("treats inconclusive data as unmeasured", () => {
    expect(recommend(scan("pass"), run([eff("inconclusive")])).recommendation).toBe("unmeasured");
  });
});

describe("statistics", () => {
  it("reports no effect when the interval crosses zero", () => {
    const pairs = [{ baseline: 0, skill: 1 }, { baseline: 1, skill: 0 }, { baseline: 0.5, skill: 0.5 }, { baseline: 1, skill: 1 }, { baseline: 0, skill: 0 }];
    const { low, high } = pairedBootstrap(pairs);
    expect(verdictOf(low, high, 5, 3, 0)).toBe("no_effect");
  });
  it("detects a consistent gain and a consistent loss", () => {
    const up = pairedBootstrap(Array.from({ length: 8 }, () => ({ baseline: 0.2, skill: 0.8 })));
    expect(verdictOf(up.low, up.high, 8, 3, 0)).toBe("improves");
    const down = pairedBootstrap(Array.from({ length: 8 }, () => ({ baseline: 0.8, skill: 0.2 })));
    expect(verdictOf(down.low, down.high, 8, 3, 0)).toBe("harms");
  });
  it("is reproducible", () => {
    const p = [{ baseline: 0, skill: 1 }, { baseline: 1, skill: 1 }, { baseline: 0, skill: 0.5 }];
    expect(pairedBootstrap(p)).toEqual(pairedBootstrap(p));
  });
  it("refuses a verdict on too little data", () => {
    expect(verdictOf(0.1, 0.5, 3, 3, 0)).toBe("inconclusive");
    expect(verdictOf(0.1, 0.5, 8, 1, 0)).toBe("inconclusive");
    expect(verdictOf(0.1, 0.5, 8, 3, 0.3)).toBe("inconclusive");
  });
});

describe("compatibility", () => {
  it("marks a broken model and a mixed overall", () => {
    const r = buildReport("h", scan("pass"), run([eff("improves"), eff("harms", { model: "b" })]), []);
    expect(r.compatibility.rows.map((x) => x.status)).toEqual(["stable", "broken"]);
    expect(r.compatibility.overall).toBe("unstable");
  });
  it("says not measured without evals", () => {
    expect(buildReport("h", scan("pass"), null, []).compatibility.overall).toBe("not_measured");
  });
});

describe("eval import schema", () => {
  const effect = { model: "m", verdict: "improves", deltaPp: 10, ciLowPp: 1, ciHighPp: 20, baselineRate: 0.5, skillRate: 0.6, controlDeltaPp: null, activationRate: 1, tasks: 6, trials: 36, erroredTrials: 0, discriminativeTasks: 2, tokensBaseline: 1, tokensSkill: 2, notes: [] };
  const result = { suiteId: "s", suiteOrigin: "generated", suiteReviewed: false, reps: 3, sandbox: "docker", complete: true, stoppedReason: null, effects: [effect], examples: [], tokensUsed: 5 };
  it("accepts a result bound to a bundle hash", () => {
    expect(EvalImportSchema.safeParse({ bundleHash: "a".repeat(64), result }).success).toBe(true);
  });
  it("rejects a missing hash and a made-up verdict", () => {
    expect(EvalImportSchema.safeParse({ result }).success).toBe(false);
    expect(EvalImportSchema.safeParse({ bundleHash: "a".repeat(64), result: { ...result, effects: [{ ...effect, verdict: "great" }] } }).success).toBe(false);
  });
});

describe("value of a skill", () => {
  const base: ModelEffect = { model: "m", verdict: "no_effect", deltaPp: 0, ciLowPp: 0, ciHighPp: 0, baselineRate: 1, skillRate: 1, controlDeltaPp: 0, activationRate: 1, tasks: 8, trials: 48, erroredTrials: 0, discriminativeTasks: 0, tokensBaseline: 1000, tokensSkill: 2000, notes: [] };
  it("says a skill is not needed when the model already solves the tasks", () => {
    expect(valueOf(base).kind).toBe("not_needed");
  });
  it("calls a gain proven only when the interval clears zero", () => {
    expect(valueOf({ ...base, verdict: "improves", deltaPp: 50, baselineRate: 0.5 }).kind).toBe("pays");
    expect(valueOf({ ...base, baselineRate: 0.7 }).kind).toBe("unproven");
  });
  it("makes no claim without data", () => {
    expect(valueOf({ ...base, verdict: "inconclusive" }).kind).toBe("unknown");
    expect(tokenMultiple({ ...base, tokensBaseline: 0 })).toBeNull();
  });
  it("reports the cost range in the reasons", () => {
    const scanPass = { status: "pass", counts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } };
    const effect = { suiteId: "s", suiteOrigin: "human", suiteReviewed: true, reps: 3, sandbox: "docker", complete: true, stoppedReason: null, effects: [{ ...base, verdict: "improves", deltaPp: 50, baselineRate: 0.5 }], examples: [], tokensUsed: 5 };
    expect(recommend(scanPass as never, effect as never).reasons.join(" ")).toContain("2.0×");
  });
});

describe("akula verify script", () => {
  it("computes the same hash the site binds a report to", async () => {
    // @ts-expect-error The script ships as plain JavaScript with no types.
    const { hashSkill } = await import("../public/akula.mjs");
    const dir = mkdtempSync(join(tmpdir(), "akula-verify-"));
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "SKILL.md"), "---\nname: x\ndescription: y\n---\nbody\n");
    writeFileSync(join(dir, "scripts", "run.py"), "print(1)\n");
    writeFileSync(join(dir, ".DS_Store"), "noise");
    const bundle = buildBundle([
      { path: "SKILL.md", data: readFileSync(join(dir, "SKILL.md")) },
      { path: "scripts/run.py", data: readFileSync(join(dir, "scripts", "run.py")) },
    ], "SKILL.md", { kind: "upload" });
    expect(hashSkill(dir)).toBe(bundle.hash);
  });
});
