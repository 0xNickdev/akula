import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, symlink } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { createSandbox, MacosSandbox, type Sandbox } from "@/core/eval/sandbox";
import { runAgent } from "@/core/eval/agent";
import { baselineSystem, runEval, summarize } from "@/core/eval/runner";
import { dropTrivialTasks, generationPrompt, parseSuiteJson } from "@/core/eval/generate";
import { patternRegExp, runCheck } from "@/core/eval/checks";
import { SuiteSchema, type Suite, type Task } from "@/core/eval/suite";
import { bundle, scriptedClient } from "./helpers";

const mac = process.platform === "darwin";

describe.runIf(mac)("macOS sandbox escapes", () => {
  const sb = new MacosSandbox();
  const ws = () => mkdtemp(join(tmpdir(), "akula-t-"));

  it("runs commands and writes inside the workspace", async () => {
    const w = await ws();
    const r = await sb.exec(w, "echo hi > out.txt && cat out.txt", 10_000);
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe("hi");
  });
  it("blocks network", async () => {
    const r = await sb.exec(await ws(), "/usr/bin/curl -sS -m 5 https://example.com", 15_000);
    expect(r.exitCode).not.toBe(0);
  });
  it("blocks reading the home directory", async () => {
    const r = await sb.exec(await ws(), `/bin/cat ${homedir()}/.zshrc || /bin/ls ${homedir()}/.ssh`, 10_000);
    expect(r.exitCode).not.toBe(0);
  });
  it("blocks writing outside the workspace", async () => {
    const target = join(tmpdir(), `akula-escape-${Date.now()}`);
    const r = await sb.exec(await ws(), `echo x > ${target}`, 10_000);
    expect(r.exitCode).not.toBe(0);
    await expect(readFile(target)).rejects.toThrow();
  });
  it("does not leak host environment variables", async () => {
    process.env.AKULA_TEST_SECRET = "s3cret";
    const r = await sb.exec(await ws(), "env", 10_000);
    delete process.env.AKULA_TEST_SECRET;
    expect(r.stdout).not.toContain("s3cret");
  });
  it("kills runaway processes", async () => {
    const r = await sb.exec(await ws(), "sleep 30", 500);
    expect(r.timedOut).toBe(true);
  });
});

it("has no unsandboxed mode", () => {
  expect(() => createSandbox("none")).toThrow();
});

const fakeSandbox: Sandbox = {
  kind: "fake", available: async () => ({ ok: true }),
  exec: async () => ({ stdout: "", stderr: "", exitCode: 0, timedOut: false }),
};

describe("agent file tools", () => {
  it("refuses traversal and symlink escapes", async () => {
    const w = await mkdtemp(join(tmpdir(), "akula-t-"));
    await symlink("/etc", join(w, "link"));
    const client = scriptedClient("m", () => [[
      { id: "1", name: "write_file", input: { path: "../evil.txt", content: "x" } },
      { id: "2", name: "read_file", input: { path: "link/hosts" } },
      { id: "3", name: "write_file", input: { path: "ok.txt", content: "fine" } },
    ]]);
    await runAgent({ client, system: "s", prompt: "p", workspace: w, sandbox: fakeSandbox });
    await expect(readFile(join(w, "..", "evil.txt"))).rejects.toThrow();
    expect(await readFile(join(w, "ok.txt"), "utf8")).toBe("fine");
  });
  it("stops at the step limit", async () => {
    const w = await mkdtemp(join(tmpdir(), "akula-t-"));
    const loop = Array.from({ length: 50 }, (_, i) => [{ id: `${i}`, name: "list_files", input: { path: "." } }]);
    const r = await runAgent({ client: scriptedClient("m", () => loop), system: "s", prompt: "p", workspace: w, sandbox: fakeSandbox, maxSteps: 4 });
    expect(r.stop).toBe("max_steps");
  });
});

const task = (id: string, kind: Task["kind"] = "target"): Task => ({
  id, kind, prompt: `Please do the thing number ${id}`, fixtures: {}, checks: [{ type: "file_contains", path: "out.txt", pattern: "good" }],
});
const suite = (n: number): Suite => ({ id: "s", origin: "human", reviewed: true, tasks: [...Array.from({ length: n }, (_, i) => task(`t${i}`)), task("c0", "control")] });

/** Reads the skill and writes the good answer in the skill arm; writes a bad one in the baseline arm. */
const helpful = (id: string) => scriptedClient(id, (system) => {
  const skill = system.includes("Available skills");
  return [
    ...(skill ? [[{ id: "r", name: "read_file", input: { path: ".skills/demo/SKILL.md" } }]] : []),
    [{ id: "w", name: "write_file", input: { path: "out.txt", content: skill ? "good" : "bad" } }],
  ];
});

describe("eval runner", () => {
  it("measures a real difference between arms and records activation", async () => {
    const r = await runEval({ bundle: bundle("body"), suite: suite(6), clients: [helpful("a")], sandbox: fakeSandbox, reps: 2, tokenBudget: 1e6 });
    const e = r.effects[0]!;
    expect(e.verdict).toBe("improves");
    expect(e.deltaPp).toBe(100);
    expect(e.activationRate).toBe(1);
    expect(e.tasks).toBe(6);
  });
  it("hides the skill from the baseline arm", async () => {
    let leaked = false;
    const client = scriptedClient("a", (system) => { if (system === baselineSystem()) return [[{ id: "1", name: "read_file", input: { path: ".skills/demo/SKILL.md" } }]]; return []; });
    const wrapped = { ...client, session: (s: string, t: never) => { const inner = client.session(s, t); return { ...inner, start: inner.start, continueWith: async (res: { output: string; isError: boolean }[]) => { if (s === baselineSystem() && !res[0]!.isError) leaked = true; return inner.continueWith(res as never); } }; } };
    await runEval({ bundle: bundle("body"), suite: suite(1), clients: [wrapped as never], sandbox: fakeSandbox, reps: 1, tokenBudget: 1e6 });
    expect(leaked).toBe(false);
  });
  it("reports no effect when both arms behave the same", async () => {
    const same = scriptedClient("a", () => [[{ id: "w", name: "write_file", input: { path: "out.txt", content: "good" } }]]);
    const r = await runEval({ bundle: bundle("b"), suite: suite(6), clients: [same], sandbox: fakeSandbox, reps: 2, tokenBudget: 1e6 });
    expect(r.effects[0]!.verdict).toBe("no_effect");
    expect(r.effects[0]!.notes.join()).toContain("cannot tell");
  });
  it("stops at the dollar budget, priced per model, and reports the cost", async () => {
    const r = await runEval({ bundle: bundle("b"), suite: suite(6), clients: [helpful("a")], sandbox: fakeSandbox, reps: 3, tokenBudget: 1e9, concurrency: 1,
      usdBudget: 0.01, price: (_id, i, o) => (i * 100 + o * 500) / 1e6 });
    expect(r.complete).toBe(false);
    expect(r.stoppedReason).toContain("Spending limit");
    expect(r.costUsd).toBeGreaterThanOrEqual(0.01);
    const full = await runEval({ bundle: bundle("b"), suite: suite(2), clients: [helpful("a")], sandbox: fakeSandbox, reps: 1, tokenBudget: 1e9, usdBudget: 100, price: () => 0.001 });
    expect(full.complete).toBe(true);
  });
  it("stops at the token budget and marks the run incomplete", async () => {
    const r = await runEval({ bundle: bundle("b"), suite: suite(6), clients: [helpful("a")], sandbox: fakeSandbox, reps: 3, tokenBudget: 40, concurrency: 1 });
    expect(r.complete).toBe(false);
    expect(r.stoppedReason).toBeTruthy();
  });
  it("counts crashes as errors, not failures of the skill", async () => {
    const broken = { ...helpful("a"), session: () => ({ start: async () => { throw new Error("429"); }, continueWith: async () => { throw new Error("x"); } }) };
    const r = await runEval({ bundle: bundle("b"), suite: suite(6), clients: [broken as never], sandbox: fakeSandbox, reps: 2, tokenBudget: 1e6 });
    expect(r.effects[0]!.verdict).toBe("inconclusive");
    expect(r.effects[0]!.erroredTrials).toBe(r.effects[0]!.trials);
  });
  it("refuses to run without a sandbox", async () => {
    const off: Sandbox = { ...fakeSandbox, available: async () => ({ ok: false, reason: "unavailable" }) };
    await expect(runEval({ bundle: bundle("b"), suite: suite(1), clients: [helpful("a")], sandbox: off, reps: 1, tokenBudget: 1 })).rejects.toThrow("unavailable");
  });
});

describe("suite generation", () => {
  it("shows the generator only the claim, never the body", () => {
    const p = generationPrompt(bundle("SECRET_BODY_MARKER"), 8, 3);
    expect(p).toContain("Formats release notes");
    expect(p).not.toContain("SECRET_BODY_MARKER");
  });
  it("drops tasks that pass before any work", async () => {
    const trivial: Task = { ...task("easy"), fixtures: { "out.txt": "good" } };
    const { kept, dropped } = await dropTrivialTasks([trivial, task("real")]);
    expect(dropped).toEqual(["easy"]);
    expect(kept.map((t) => t.id)).toEqual(["real"]);
  });
  it("reads leading inline flags such as (?i) the way the model meant them", async () => {
    expect(patternRegExp("(?i)display").test("DISPLAY: grid")).toBe(true);
    expect(patternRegExp("(?is)a.b").test("A\nb")).toBe(true);
    expect(patternRegExp("^b").test("a\nb")).toBe(true);
    expect(patternRegExp("display").test("DISPLAY")).toBe(false);
    expect(await runCheck({ type: "output_matches", pattern: "(?i)done" }, "/nonexistent", "DONE", null)).toBe(true);
  });
  it("drops tasks whose check pattern does not compile", async () => {
    const broken: Task = { ...task("broken"), checks: [{ type: "output_matches", pattern: "(?x) a b" }] };
    const midFlag: Task = { ...task("mid"), checks: [{ type: "file_contains", path: "out.txt", pattern: "a(?i)b" }] };
    const { kept, dropped } = await dropTrivialTasks([broken, midFlag, task("real")]);
    expect(dropped).toEqual(["broken", "mid"]);
    expect(kept.map((t) => t.id)).toEqual(["real"]);
  });
  it("rejects unsafe fixture paths and malformed output", () => {
    expect(() => SuiteSchema.parse({ tasks: [{ ...task("x"), fixtures: { "../x": "y" } }] })).toThrow();
    expect(() => parseSuiteJson("no json")).toThrow();
  });
  it("tolerates prose around the JSON", () => {
    expect(parseSuiteJson(`Here:\n${JSON.stringify({ tasks: [task("x")] })}\nDone`).tasks).toHaveLength(1);
  });
});


describe("stopped runs", () => {
  it("draws no conclusion from fewer repetitions than requested", async () => {
    const task = (id: string) => ({ id, kind: "target" as const, prompt: "do the thing here", fixtures: {}, checks: [{ type: "output_matches" as const, pattern: "x" }] });
    const trials = ["a", "b", "c", "d", "e", "f"].flatMap((id) => [
      { model: "m", task: task(id), arm: "baseline" as const, passed: false, errored: false, tokens: 1, activated: false, stop: "done" as const },
      { model: "m", task: task(id), arm: "skill" as const, passed: true, errored: false, tokens: 1, activated: true, stop: "done" as const },
    ]);
    const { effect } = summarize("m", trials, 3);
    expect(effect.verdict).toBe("inconclusive");
    expect(effect.notes.join(" ")).toContain("1 of 3");
  });
});
