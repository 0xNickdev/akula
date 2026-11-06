// Proves each task can measure something: checks must fail on the untouched task and pass on the reference solution.
// Run on a host with Docker: npx tsx evals/validate.mts evals/<name>.json
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runChecks } from "../src/core/eval/checks";
import { createSandbox } from "../src/core/eval/sandbox";
import { SuiteSchema, type Task } from "../src/core/eval/suite";

const file = process.argv[2]!;
const suite = SuiteSchema.parse(JSON.parse(await readFile(file, "utf8")));
const solutions = JSON.parse(await readFile(file.replace(/\.json$/, ".solutions.json"), "utf8")) as Record<string, Record<string, string>>;
const sandbox = createSandbox();
const ready = await sandbox.available();
if (!ready.ok) throw new Error(ready.reason);

async function passes(t: Task, extra: Record<string, string>) {
  const ws = await mkdtemp(join(tmpdir(), "akula-val-"));
  try {
    for (const [p, c] of Object.entries({ ...t.fixtures, ...extra })) {
      await mkdir(dirname(join(ws, p)), { recursive: true });
      await writeFile(join(ws, p), c);
    }
    return await runChecks(t.checks, ws, "", sandbox);
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}

let bad = 0;
for (const t of suite.tasks) {
  const untouched = await passes(t, {});
  const solved = await passes(t, solutions[t.id] ?? {});
  const ok = !untouched && solved;
  if (!ok) bad++;
  console.log(`${ok ? "ok " : "BAD"} ${t.id}  untouched=${untouched ? "passes" : "fails"} solved=${solved ? "passes" : "fails"}`);
}
console.log(bad ? `${bad} broken tasks` : `All ${suite.tasks.length} tasks are valid`);
process.exit(bad ? 1 : 0);
