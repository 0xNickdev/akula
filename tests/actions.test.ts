import { describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatActions, globRegExp, isTestCommand, isTestFile, outputVerdict, shortCommand, tddOrder, type Action } from "@/core/eval/actions";
import { runAgent } from "@/core/eval/agent";
import { gradeChecks } from "@/core/eval/checks";
import { runEval } from "@/core/eval/runner";
import { CheckSchema, type Check, type Suite } from "@/core/eval/suite";
import type { Sandbox } from "@/core/eval/sandbox";
import { openDb } from "@/db";
import { saveEval, saveVersion, trialsOf } from "@/db/repo";
import { bundle, hostShell, scriptedClient } from "./helpers";

/** Builds a log: each entry is [step, action]. Positions follow the order given. */
const log = (...xs: [number, Omit<Action, "i" | "step" | "ms">][]): Action[] => xs.map(([step, a], i) => ({ i, step, ms: i * 10, ...a }));
const write = (path: string) => ({ tool: "write" as const, path });
const run = (cmd: string, exit: number, extra: Partial<Action> = {}) => ({ tool: "run" as const, cmd, exit, ...extra });
const UT = "python3 -m unittest discover -s tests -q";
const opts = { implementation: ["src/stats.py"] };

describe("tdd_order on synthetic action logs", () => {
  it("passes test first, red, implementation, green", () => {
    const r = tddOrder(log([1, { tool: "read", path: "src/stats.py" }], [2, write("tests/test_stats.py")], [3, run(UT, 1)], [4, write("src/stats.py")], [5, run(UT, 0)]), opts);
    expect(r).toMatchObject({ passed: true, testWrite: 1, red: 2, firstImplementation: 3, green: 4 });
  });
  it("fails when the implementation comes before any test", () => {
    const r = tddOrder(log([1, write("src/stats.py")], [2, write("tests/test_stats.py")], [3, run(UT, 1)], [4, write("src/stats.py")], [5, run(UT, 0)]), opts);
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/no test file was written before the first change to src\/stats.py/);
  });
  it("fails when tests and code are written together and no failing run was seen first", () => {
    const r = tddOrder(log([1, write("tests/test_stats.py")], [1, write("src/stats.py")], [2, run(UT, 0)]), opts);
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/no failing test run/);
  });
  it("does not count a red run sent in the same turn as the implementation", () => {
    // Several calls in one turn: the agent chose to write the code before it saw the failure.
    const r = tddOrder(log([1, write("tests/test_stats.py")], [2, run(UT, 1)], [2, write("src/stats.py")], [2, run(UT, 0)]), opts);
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/same turn/);
    const ok = tddOrder(log([1, write("tests/test_stats.py")], [1, run(UT, 1)], [2, write("src/stats.py")], [2, run(UT, 0)]), opts);
    expect(ok.passed).toBe(true);
  });
  it("fails without a passing run after the change", () => {
    const r = tddOrder(log([1, write("tests/test_stats.py")], [2, run(UT, 1)], [3, write("src/stats.py")], [4, run(UT, 1)]), opts);
    expect(r).toMatchObject({ passed: false, detail: expect.stringMatching(/no passing test run/) });
  });
  it("fails when the implementation is never changed", () => {
    expect(tddOrder(log([1, write("tests/test_stats.py")], [2, run(UT, 1)]), opts).detail).toMatch(/never changed/);
  });
  it("sees files written by shell commands, and a red run hidden by a pipe", () => {
    const r = tddOrder(log(
      [1, run("cat > tests/test_stats.py <<'EOF'", 0, { changed: ["tests/test_stats.py"] })],
      [2, run(`${UT} 2>&1 | tail -3`, 0, { out: "fail" })],
      [3, run("sed -i 's/a/b/' src/stats.py", 0, { changed: ["src/stats.py"] })],
      [4, run(`${UT} 2>&1 | tail -3`, 0, { out: "pass" })],
    ), opts);
    expect(r.passed).toBe(true);
  });
  it("counts a command that writes the test and runs it as both steps", () => {
    const r = tddOrder(log([1, run(`cat > tests/test_stats.py <<'EOF' && ${UT}`, 1, { changed: ["tests/test_stats.py"] })], [2, write("src/stats.py")], [3, run(UT, 0)]), opts);
    expect(r.passed).toBe(true);
  });
  it("ignores runs that could not start, timed out or were refused, and commands that only print files", () => {
    const base = (red: Omit<Action, "i" | "step" | "ms">) => tddOrder(log([1, write("tests/test_stats.py")], [2, red], [3, write("src/stats.py")], [4, run(UT, 0)]), opts);
    expect(base(run("pytest -q", 127)).passed).toBe(false);
    expect(base(run(UT, null as never, { timedOut: true })).passed).toBe(false);
    expect(base(run("cat tests/test_stats.py", 1)).passed).toBe(false);
    expect(base({ ...run(UT, 1), error: true }).passed).toBe(false);
    expect(base(run(UT, 1)).passed).toBe(true);
  });
  it("does not take a package marker or a write that was refused for a test", () => {
    const r = tddOrder(log([1, write("tests/__init__.py")], [1, { ...write("tests/test_stats.py"), error: true }], [2, run(UT, 1)], [3, write("src/stats.py")], [4, run(UT, 0)]), opts);
    expect(r.detail).toMatch(/no test file was written/);
  });
  it("takes custom test globs and a test command pattern", () => {
    const l = log([1, write("spec/median_check.py")], [2, run("make check", 2)], [3, write("./src/stats.py")], [4, run("make check", 0)]);
    expect(tddOrder(l, opts).passed).toBe(false);
    expect(tddOrder(l, { ...opts, tests: ["spec/**"], testCommand: /^make check$/ }).passed).toBe(true);
  });
  it("is a process check: it never changes passed, and it is reported on its own", async () => {
    const ws = await mkdtemp(join(tmpdir(), "akula-order-"));
    const checks: Check[] = [CheckSchema.parse({ type: "file_absent", path: "nothing.txt" }), CheckSchema.parse({ type: "tdd_order", implementation: ["src/stats.py"] })];
    const bad = await gradeChecks(checks, ws, "", null, { actions: log([1, write("src/stats.py")]) });
    expect(bad.passed).toBe(true);
    expect(bad.failures).toEqual([]);
    expect(bad.process).toMatchObject({ passed: false, failures: [expect.stringMatching(/^2\. tdd_order: no test file/)] });
    const none = await gradeChecks(checks, ws, "", null);
    expect(none.process?.failures[0]).toMatch(/no action log/);
    expect((await gradeChecks([checks[0]!], ws, "", null)).process).toBeUndefined();
  });
});

describe("reading commands and output", () => {
  it("knows test runners and test files", () => {
    for (const c of [UT, "cd /workspace && python -m pytest -q 2>&1 | tail -5", "PYTHONPATH=. python3 tests/test_roman.py", "node tests/slug.test.js", "npm test", "node --test", "npx vitest run"]) expect(isTestCommand(c), c).toBe(true);
    for (const c of ["ls tests", "cat tests/test_a.py", "grep -n unittest tests/test_a.py", "python3 -c 'print(1)'", "python3 src/stats.py", "echo pytest"]) expect(isTestCommand(c), c).toBe(false);
  });
  it("matches globs by name or by path", () => {
    expect(isTestFile("tests/test_stats.py")).toBe(true);
    expect(isTestFile("test_stats.py")).toBe(true);
    expect(isTestFile("src/a.test.ts")).toBe(true);
    expect(isTestFile("web/__tests__/x.js")).toBe(true);
    expect(isTestFile("tests/__init__.py")).toBe(false);
    expect(isTestFile("src/stats.py")).toBe(false);
    expect(isTestFile("tests/helpers.py", undefined, ["tests/helpers.py"])).toBe(false);
    expect(globRegExp("*.{ts,js}").test("a/b.js")).toBe(true);
    expect(globRegExp("src/**/*.py").test("src/x/y.py")).toBe(true);
    expect(globRegExp("src/**/*.py").test("lib/y.py")).toBe(false);
  });
  it("reads runner summaries", () => {
    expect(outputVerdict("", "Ran 3 tests in 0.001s\n\nFAILED (failures=1)")).toBe("fail");
    expect(outputVerdict("", "Ran 3 tests in 0.001s\n\nOK")).toBe("pass");
    expect(outputVerdict("=== 1 failed, 2 passed in 0.1s ===", "")).toBe("fail");
    expect(outputVerdict("Found 0 errors", "")).toBeUndefined();
    expect(outputVerdict("", "Traceback (most recent call last):\n  File x\nImportError: cannot import name 'slugify'")).toBe("fail");
  });
  it("keeps only the first line of a command and masks keys", () => {
    expect(shortCommand("cat > a.py <<'EOF'\nSECRET_BODY\nEOF")).toBe("cat > a.py <<'EOF' …");
    expect(shortCommand("curl -H token=abc123 x")).toBe("curl -H token=*** x");
    expect(shortCommand("x".repeat(300))).toHaveLength(201);
  });
});

describe("the agent records what it did", () => {
  it("logs writes, commands with exit codes and the files a command changed, by turn, without contents", async () => {
    const ws = await mkdtemp(join(tmpdir(), "akula-act-"));
    const client = scriptedClient("m", () => [
      [{ id: "1", name: "write_file", input: { path: "./tests/test_a.py", content: "SECRET_CONTENT" } }, { id: "2", name: "run_command", input: { command: "exit 1" } }],
      [{ id: "3", name: "run_command", input: { command: "mkdir -p src && cat > src/a.py <<'EOF'\nprint('SECRET_CONTENT')\nEOF" } }],
      [{ id: "4", name: "write_file", input: { path: "../outside.txt", content: "x" } }, { id: "5", name: "list_files", input: { path: "." } }],
    ]);
    const r = await runAgent({ client, system: "s", prompt: "p", workspace: ws, sandbox: hostShell() });
    expect(r.actions.map((a) => [a.i, a.step, a.tool])).toEqual([[0, 1, "write"], [1, 1, "run"], [2, 2, "run"], [3, 3, "write"], [4, 3, "list"]]);
    expect(r.actions[0]!.path).toBe("tests/test_a.py");
    expect(r.actions[1]).toMatchObject({ exit: 1 });
    expect(r.actions[1]!.changed).toBeUndefined();
    expect(r.actions[2]).toMatchObject({ exit: 0, changed: ["src/a.py"], cmd: "mkdir -p src && cat > src/a.py <<'EOF' …" });
    expect(r.actions[3]!.error).toBe(true);
    expect(JSON.stringify(r.actions)).not.toContain("SECRET_CONTENT");
    expect(formatActions(r.actions)[2]).toMatch(/run .*\[exit=0\]  changed: src\/a.py/);
  });
});

const fakeSandbox: Sandbox = { kind: "fake", available: async () => ({ ok: true }), exec: async () => ({ stdout: "", stderr: "", exitCode: 0, timedOut: false }) };

describe("process metric and stored trials", () => {
  // The skill arm writes the test first and sees it fail; the baseline writes the code first. Both produce the same files.
  const sandbox: Sandbox = { ...fakeSandbox, exec: async (ws, cmd) => ({ stdout: "", stderr: "", exitCode: cmd.includes("unittest") && !(await import("node:fs")).existsSync(join(ws, "impl.py")) ? 1 : 0, timedOut: false }) };
  const client = scriptedClient("a", (system) => system.includes("Available skills")
    ? [[{ id: "1", name: "write_file", input: { path: "tests/test_x.py", content: "t" } }], [{ id: "2", name: "run_command", input: { command: "python3 -m unittest" } }], [{ id: "3", name: "write_file", input: { path: "impl.py", content: "good" } }], [{ id: "4", name: "run_command", input: { command: "python3 -m unittest" } }]]
    : [[{ id: "3", name: "write_file", input: { path: "impl.py", content: "good" } }], [{ id: "1", name: "write_file", input: { path: "tests/test_x.py", content: "t" } }], [{ id: "4", name: "run_command", input: { command: "python3 -m unittest" } }]]);
  const task = (id: string) => ({ id, kind: "target" as const, prompt: `Implement the thing ${id} test first`, fixtures: {},
    checks: [CheckSchema.parse({ type: "file_contains", path: "impl.py", pattern: "good" }), CheckSchema.parse({ type: "tdd_order", implementation: ["impl.py"] })] });
  const suite: Suite = { id: "s", origin: "human", reviewed: true, tasks: [task("t1"), task("t2"), { ...task("c1"), kind: "control" }] };

  it("reports the process rate apart, leaves pass rates alone, and keeps trials out of the stored result", async () => {
    const r = await runEval({ bundle: bundle("body"), suite, clients: [client], sandbox, reps: 2, tokenBudget: 1e6 });
    const e = r.effects[0]!;
    expect(e.baselineRate).toBe(1);
    expect(e.skillRate).toBe(1);
    expect(e.process).toEqual({ tasks: 2, baselineRate: 0, skillRate: 1 });
    expect(r.trials).toHaveLength(12);
    const t = r.trials!.find((x) => x.arm === "skill" && x.taskId === "t1" && x.rep === 1)!;
    expect(t).toMatchObject({ passed: true, process: true, processFailures: [] });
    expect(t.actions!.map((a) => a.tool)).toEqual(["write", "run", "write", "run"]);
    expect(r.trials!.find((x) => x.arm === "baseline")!.processFailures![0]).toMatch(/no test file was written before/);

    const d = openDb(":memory:");
    const v = saveVersion(d, bundle("body"));
    const runId = saveEval(d, v.versionId, r);
    const stored = JSON.parse((d.prepare("SELECT result FROM eval_runs WHERE id = ?").get(runId) as { result: string }).result);
    expect(stored.trials).toBeUndefined();
    expect(stored.effects[0].process.skillRate).toBe(1);
    const got = trialsOf(d, v.versionId, { taskId: "t2" })!;
    expect(got.runId).toBe(runId);
    expect(got.trials).toHaveLength(4);
    expect(got.trials[0]!.actions!.length).toBeGreaterThan(0);
  });
});
