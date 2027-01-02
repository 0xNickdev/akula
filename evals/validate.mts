// Proves each task can measure something: checks must fail on the untouched task and pass on the reference solution.
// Run on a host with Docker: npx tsx evals/validate.mts evals/<name>.json [--verbose] [--only=a,b] [--allow-unverified]
// Every task needs a reference solution in <name>.solutions.json; --allow-unverified lets tasks without one through.
// Tasks with a tdd_order check are also replayed through the agent loop with a scripted client (no model):
// the reference written test first must hold the order, the same files written code first must not.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isTestCommand, isTestFile } from "../src/core/eval/actions";
import { runAgent } from "../src/core/eval/agent";
import { gradeChecks } from "../src/core/eval/checks";
import type { ModelClient, ModelSession, ToolCall } from "../src/core/eval/model";
import { createSandbox } from "../src/core/eval/sandbox";
import { SuiteSchema, type Task } from "../src/core/eval/suite";

const file = process.argv[2]!;
const suite = SuiteSchema.parse(JSON.parse(await readFile(file, "utf8")));
const solutionsFile = file.replace(/\.json$/, ".solutions.json");
const solutions = JSON.parse(await readFile(solutionsFile, "utf8").catch(() => "{}")) as Record<string, Record<string, string>>;
const verbose = process.argv.includes("--verbose");
const allowUnverified = process.argv.includes("--allow-unverified");
const sandbox = createSandbox();
const ready = await sandbox.available();
if (!ready.ok) throw new Error(ready.reason);

async function workspace(t: Task, extra: Record<string, string>) {
  const ws = await mkdtemp(join(tmpdir(), "akula-val-"));
  for (const [p, c] of Object.entries({ ...t.fixtures, ...extra })) {
    await mkdir(dirname(join(ws, p)), { recursive: true });
    await writeFile(join(ws, p), c);
  }
  return ws;
}

async function passes(t: Task, extra: Record<string, string>) {
  const ws = await workspace(t, extra);
  try {
    const r = await gradeChecks(t.checks, ws, "", sandbox, { fixtures: t.fixtures });
    if (verbose && (Object.keys(extra).length ? !r.passed : r.passed === false)) for (const f of r.failures) console.log(`      ${Object.keys(extra).length ? "solved" : "untouched"}: ${f.slice(0, 300)}`);
    return r.passed;
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}

/** Plays fixed turns through the real agent loop, so the action log is recorded exactly as in a run. */
function replay(turns: ToolCall[][]): ModelClient {
  return {
    id: "replay",
    session(): ModelSession {
      let i = 0;
      const next = () => ({ text: "", toolCalls: turns[i++] ?? [], stop: "tool_use" as const, inputTokens: 0, outputTokens: 0 });
      return { start: async () => next(), continueWith: async () => next() };
    },
    complete: async () => ({ text: "", tokens: 0 }),
  };
}

/** The order check on the reference played test first (must hold) and code first (must not). */
async function orderHolds(t: Task, solution: Record<string, string>): Promise<{ testFirst: boolean; codeFirst: boolean; detail: string } | null> {
  const order = t.checks.find((c) => c.type === "tdd_order");
  if (!order) return null;
  const proc = t.checks.find((c) => c.type === "tdd_process");
  const cmd = proc?.test ?? t.checks.map((c) => (c.type === "command" ? c.run : "")).find((r) => r && isTestCommand(r)) ?? "python3 -m unittest discover -s tests -q";
  const impl = new Set(order.implementation);
  const writes = (pred: (p: string) => boolean) => Object.entries(solution).filter(([p]) => pred(p)).map(([path, content], i): ToolCall => ({ id: `w${path}${i}`, name: "write_file", input: { path, content } }));
  const tests = writes((p) => !impl.has(p));
  const code = writes((p) => impl.has(p));
  const runTests = (id: string): ToolCall[] => [{ id, name: "run_command", input: { command: cmd } }];
  if (!tests.some((w) => isTestFile(String(w.input.path), order.tests, order.implementation))) return { testFirst: false, codeFirst: false, detail: "the reference has no test file" };
  const play = async (turns: ToolCall[][]) => {
    const ws = await workspace(t, {});
    try {
      const run = await runAgent({ client: replay(turns), system: "", prompt: "", workspace: ws, sandbox });
      const g = await gradeChecks([order], ws, "", sandbox, { actions: run.actions });
      return { ok: g.process?.passed === true, detail: g.process?.failures.join("; ") ?? "" };
    } finally {
      await rm(ws, { recursive: true, force: true });
    }
  };
  const first = await play([tests, runTests("red"), code, runTests("green")]);
  const after = await play([code, tests, runTests("green")]);
  return { testFirst: first.ok, codeFirst: after.ok, detail: first.ok ? "" : first.detail };
}

let bad = 0, unverified = 0;
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
for (const t of suite.tasks) {
  if (only && !only.includes(t.id)) continue;
  const untouched = await passes(t, {});
  const has = t.id in solutions;
  const solved = has ? await passes(t, solutions[t.id]!) : null;
  const order = has ? await orderHolds(t, solutions[t.id]!) : null;
  const orderOk = !order || (order.testFirst && !order.codeFirst);
  const ok = !untouched && (solved === true || (solved === null && allowUnverified)) && orderOk;
  if (!ok) bad++;
  if (solved === null) unverified++;
  const orderText = order ? ` order: test-first=${order.testFirst ? "holds" : "fails"} code-first=${order.codeFirst ? "holds" : "fails"}` : "";
  console.log(`${ok ? "ok " : "BAD"} ${t.id}  untouched=${untouched ? "passes" : "fails"} solved=${solved === null ? "no reference" : solved ? "passes" : "fails"}${orderText}`);
  if (verbose && order?.detail) console.log(`      order: ${order.detail.slice(0, 300)}`);
}
if (unverified) console.log(`${unverified} tasks have no reference solution${allowUnverified ? "" : " (each counts as broken; --allow-unverified to let them through)"}`);
console.log(bad ? `${bad} broken tasks` : `All ${suite.tasks.length} tasks are valid`);
process.exit(bad ? 1 : 0);
