// Proves each task can measure something: checks must fail on the untouched task and pass on the reference solution.
// Run on a host with Docker: npx tsx evals/validate.mts evals/<name>.json [--verbose]
// Tasks without a reference solution are only checked to fail untouched, and are listed as unverified.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gradeChecks } from "../src/core/eval/checks";
import { createSandbox } from "../src/core/eval/sandbox";
import { SuiteSchema, type Task } from "../src/core/eval/suite";

const file = process.argv[2]!;
const suite = SuiteSchema.parse(JSON.parse(await readFile(file, "utf8")));
const solutionsFile = file.replace(/\.json$/, ".solutions.json");
const solutions = JSON.parse(await readFile(solutionsFile, "utf8").catch(() => "{}")) as Record<string, Record<string, string>>;
const verbose = process.argv.includes("--verbose");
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
    const r = await gradeChecks(t.checks, ws, "", sandbox, { fixtures: t.fixtures });
    if (verbose && (Object.keys(extra).length ? !r.passed : r.passed === false)) for (const f of r.failures) console.log(`      ${Object.keys(extra).length ? "solved" : "untouched"}: ${f.slice(0, 300)}`);
    return r.passed;
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}

let bad = 0, unverified = 0;
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
for (const t of suite.tasks) {
  if (only && !only.includes(t.id)) continue;
  const untouched = await passes(t, {});
  const has = t.id in solutions;
  const solved = has ? await passes(t, solutions[t.id]!) : null;
  const ok = !untouched && solved !== false;
  if (!ok) bad++;
  if (solved === null) unverified++;
  console.log(`${ok ? "ok " : "BAD"} ${t.id}  untouched=${untouched ? "passes" : "fails"} solved=${solved === null ? "no reference" : solved ? "passes" : "fails"}`);
}
if (unverified) console.log(`${unverified} tasks have no reference solution`);
console.log(bad ? `${bad} broken tasks` : `All ${suite.tasks.length} tasks are valid`);
process.exit(bad ? 1 : 0);
