import { randomUUID } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Check } from "./suite";
import { scratchRoot, type Sandbox } from "./sandbox";
import { tddOrder, type Action } from "./actions";

const MAX_READ = 1024 * 1024;
/** Where the sandbox image keeps the browser grader (see sandbox/browser-check.mjs). */
export const BROWSER_GRADER = "/opt/akula/browser-check.mjs";

async function read(ws: string, path: string): Promise<string | null> {
  try {
    const p = join(ws, path);
    const s = await stat(p);
    if (!s.isFile() || s.size > MAX_READ) return null;
    return await readFile(p, "utf8");
  } catch { return null; }
}

/**
 * Builds the RegExp for a check pattern. Models often write Python or PCRE style leading
 * inline flags such as (?i) or (?is), which JavaScript rejects; those become JS flags.
 * Anything else JavaScript cannot parse still throws.
 */
export function patternRegExp(pattern: string): RegExp {
  const m = /^\(\?([ims]+)\)/.exec(pattern);
  const flags = new Set(["m", ...(m ? m[1]! : "")]);
  return new RegExp(m ? pattern.slice(m[0].length) : pattern, [...flags].join(""));
}

/** The reason a check's pattern cannot be compiled, or null when it is fine. */
export function patternError(c: Check): string | null {
  const pats: string[] = [];
  if (c.type === "file_contains" || c.type === "file_not_contains" || c.type === "output_matches") pats.push(c.pattern);
  if (c.type === "tdd_process") for (const m of c.mutants) if (m.find) pats.push(m.find);
  if (c.type === "tdd_order" && c.testCommand) pats.push(c.testCommand);
  try { for (const p of pats) patternRegExp(p); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/** Checks that only look at the presence or wording of files. They cannot tell whether the work is any good. */
export const PRESENCE_TYPES = new Set<Check["type"]>(["file_exists", "file_absent", "file_contains", "file_not_contains", "output_matches"]);
/** Checks that measure the result itself: code that runs, a page that renders, tests that catch bugs. */
export const OUTCOME_TYPES = new Set<Check["type"]>(["render", "behaviour", "tdd_process"]);

/** A command that only lists, greps or tests for files is a presence check written in shell. */
export function isPresenceCommand(run: string): boolean {
  const parts = run.split(/&&|\|\||;|\n/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^(!\s*)?(ls|test\s+-[defs]|\[\s+-[defs]|grep|find|wc|cat|head)\b/.test(p) || /^(test|\[)\s+\$\(\s*(grep|ls|find|wc)\b/.test(p));
}

/**
 * Checks about how the agent worked rather than what it made. They never decide whether a trial passed:
 * their result is reported as a separate process metric, so adding one does not change pass rates.
 */
export const PROCESS_TYPES = new Set<Check["type"]>(["tdd_order"]);

export const isPresenceCheck = (c: Check) => PRESENCE_TYPES.has(c.type) || (c.type === "command" && isPresenceCommand(c.run));

export interface CheckContext {
  /** The task's fixtures: tdd_process puts the original implementation back from them. */
  fixtures?: Record<string, string>;
  /** Position of the check in its task, used to name screenshots. */
  index?: number;
  /** The agent's action log, for process checks. Without it they fail. */
  actions?: Action[];
}

export interface CheckOutcome { passed: boolean; detail?: string; shots?: string[] }

/** Deterministic grading only. No model ever decides whether a trial passed. */
export async function runCheck(c: Check, ws: string, finalText: string, sandbox: Sandbox | null, ctx: CheckContext = {}): Promise<boolean> {
  return (await gradeCheck(c, ws, finalText, sandbox, ctx)).passed;
}

export async function gradeCheck(c: Check, ws: string, finalText: string, sandbox: Sandbox | null, ctx: CheckContext = {}): Promise<CheckOutcome> {
  switch (c.type) {
    case "file_exists": return { passed: (await read(ws, c.path)) !== null };
    case "file_absent": return { passed: (await read(ws, c.path)) === null };
    case "file_contains": { const t = await read(ws, c.path); return { passed: t !== null && patternRegExp(c.pattern).test(t) }; }
    case "file_not_contains": { const t = await read(ws, c.path); return { passed: t !== null && !patternRegExp(c.pattern).test(t) }; }
    case "output_matches": return { passed: patternRegExp(c.pattern).test(finalText) };
    case "command": {
      if (!sandbox) return { passed: false, detail: "needs a sandbox" };
      return { passed: (await sandbox.exec(ws, c.run, 60_000)).exitCode === 0 };
    }
    case "render": case "behaviour": return browserCheck(c, ws, sandbox, ctx.index ?? 0);
    case "tdd_process": return tddProcess(c, ws, sandbox, ctx.fixtures ?? {});
    case "tdd_order": {
      if (!ctx.actions) return { passed: false, detail: "no action log" };
      const r = tddOrder(ctx.actions, { implementation: c.implementation, ...(c.tests ? { tests: c.tests } : {}), ...(c.testCommand ? { testCommand: patternRegExp(c.testCommand) } : {}) });
      return { passed: r.passed, ...(r.detail ? { detail: r.detail } : {}) };
    }
  }
}

/** Whether the outcome checks pass. Process checks are left out, as in gradeChecks. */
export async function runChecks(checks: Check[], ws: string, finalText: string, sandbox: Sandbox | null, ctx: CheckContext = {}): Promise<boolean> {
  for (const [i, c] of checks.entries()) if (!PROCESS_TYPES.has(c.type) && !(await runCheck(c, ws, finalText, sandbox, { ...ctx, index: i }))) return false;
  return true;
}

export interface Graded {
  /** The outcome checks only. */
  passed: boolean;
  failures: string[];
  shots: string[];
  /** Present when the task has process checks: whether they all held, and which did not. */
  process?: { passed: boolean; failures: string[] };
}

/** Runs every check, even after one fails, so that all screenshots exist and every failure is named. */
export async function gradeChecks(checks: Check[], ws: string, finalText: string, sandbox: Sandbox | null, ctx: CheckContext = {}): Promise<Graded> {
  const failures: string[] = [], shots: string[] = [], processFailures: string[] = [];
  let hasProcess = false;
  for (const [i, c] of checks.entries()) {
    const r = await gradeCheck(c, ws, finalText, sandbox, { ...ctx, index: i });
    shots.push(...(r.shots ?? []));
    const line = `${i + 1}. ${c.type}${r.detail ? `: ${r.detail}` : ""}`;
    if (PROCESS_TYPES.has(c.type)) { hasProcess = true; if (!r.passed) processFailures.push(line); }
    else if (!r.passed) failures.push(line);
  }
  return { passed: failures.length === 0, failures, shots, ...(hasProcess ? { process: { passed: processFailures.length === 0, failures: processFailures } } : {}) };
}

/** Writes a host file under root without following anything the agent may have planted there. */
async function writeInside(root: string, rel: string, content: string) {
  const full = join(root, rel);
  await rm(full, { force: true, recursive: true });
  await mkdir(dirname(full), { recursive: true });
  const real = await realpath(dirname(full)), top = await realpath(root);
  if (real !== top && !real.startsWith(top + "/")) throw new Error(`${rel} leads outside the workspace`);
  await writeFile(full, content, { flag: "wx" });
}

/** The grader's verdict is its last stdout line. The page under test cannot write to that stream. */
export function parseGraderOutput(stdout: string): { ok: boolean; failures: { where: string; what: string; message: string }[]; shots: string[] } | null {
  const line = stdout.trim().split("\n").pop() ?? "";
  try {
    const j = JSON.parse(line) as { ok?: unknown; failures?: unknown; shots?: unknown };
    if (typeof j.ok !== "boolean" || !Array.isArray(j.failures)) return null;
    return { ok: j.ok, failures: j.failures as never, shots: Array.isArray(j.shots) ? (j.shots as string[]) : [] };
  } catch { return null; }
}

async function browserCheck(c: Extract<Check, { type: "render" | "behaviour" }>, ws: string, sandbox: Sandbox | null, index: number): Promise<CheckOutcome> {
  if (!sandbox || sandbox.kind !== "docker") return { passed: false, detail: `${c.type} checks need the Docker sandbox image with Chromium` };
  const dir = `.akula-grade/${randomUUID().slice(0, 8)}`;
  const name = `c${index + 1}-${c.type}`;
  const { type, ...rest } = c;
  const spec = { ...rest, mode: type, name, shots: ".akula-grade/shots" };
  await writeInside(ws, `${dir}/spec.json`, JSON.stringify(spec));
  const r = await sandbox.exec(ws, `node ${BROWSER_GRADER} ${dir}/spec.json`, 180_000);
  await rm(join(ws, dir), { recursive: true, force: true });
  if (r.timedOut) return { passed: false, detail: "the browser check timed out" };
  const out = parseGraderOutput(r.stdout);
  if (!out) return { passed: false, detail: `the browser check did not report: ${(r.stderr || r.stdout).trim().split("\n").slice(-2).join(" ").slice(0, 200)}` };
  const detail = out.failures.slice(0, 4).map((f) => `[${f.where}] ${f.what}: ${f.message}`).join("; ");
  return { passed: out.ok && r.exitCode === 0, ...(detail ? { detail } : {}), shots: out.shots };
}

const PY_FRESH = "export PYTHONDONTWRITEBYTECODE=1; find . -name __pycache__ -prune -exec rm -rf {} + 2>/dev/null;";

async function tddProcess(c: Extract<Check, { type: "tdd_process" }>, ws: string, sandbox: Sandbox | null, fixtures: Record<string, string>): Promise<CheckOutcome> {
  if (!sandbox) return { passed: false, detail: "needs a sandbox" };
  const root = await mkdtemp(join(scratchRoot(), "akula-tdd-"));
  let n = 0;
  // Each variant runs in its own copy, so the final workspace stays as the agent left it for the other checks.
  const variant = async (change: (dir: string) => Promise<void>) => {
    const dir = join(root, `v${n++}`);
    await cp(ws, dir, { recursive: true, verbatimSymlinks: true });
    await rm(join(dir, ".akula-grade"), { recursive: true, force: true });
    await change(dir);
    return sandbox.exec(dir, `${PY_FRESH} ${c.test}`, 120_000);
  };
  const passes = (r: { exitCode: number | null; timedOut: boolean }) => r.exitCode === 0 && !r.timedOut;
  try {
    if (!passes(await variant(async () => {}))) return { passed: false, detail: "the tests do not pass on the final code" };
    const red = await variant(async (dir) => {
      for (const p of c.implementation) {
        const orig = c.original?.[p] ?? fixtures[p];
        if (orig === undefined) await rm(join(dir, p), { force: true, recursive: true });
        else await writeInside(dir, p, orig);
      }
    });
    if (passes(red)) return { passed: false, detail: "the tests also pass on the original implementation, so they do not test the change" };
    for (const m of c.mutants) {
      let applied = true;
      const r = await variant(async (dir) => {
        const full = join(dir, m.path);
        const info = await lstat(full).catch(() => null);
        const cur = info?.isFile() ? await readFile(full, "utf8") : null;
        let next: string;
        if (m.content !== undefined) next = m.content;
        else if (cur === null) { applied = false; return; }
        else if (m.append !== undefined) next = `${cur}\n${m.append}\n`;
        else { const re = patternRegExp(m.find!); applied = re.test(cur); next = cur.replace(re, m.replace ?? ""); }
        await writeInside(dir, m.path, next);
      });
      if (!applied) return { passed: false, detail: `mutant "${m.name}" could not be applied to ${m.path}` };
      if (passes(r)) return { passed: false, detail: `the tests miss mutant "${m.name}"` };
    }
    return { passed: true };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
