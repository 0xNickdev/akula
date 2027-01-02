import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, posix } from "node:path";

/**
 * One tool call of an agent run, in the order it ran. Kept small on purpose: paths, the first
 * line of a command and its exit code. Never file contents or command output.
 */
export interface Action {
  /** Position in the run, from 0. */
  i: number;
  /** The model turn the call came in. Calls of one turn were chosen together, before any of their results were seen. */
  step: number;
  /** Milliseconds since the run started. */
  ms: number;
  tool: "list" | "read" | "write" | "run";
  path?: string;
  /** First line of the command, at most 200 characters. A heredoc body is never kept. */
  cmd?: string;
  exit?: number | null;
  timedOut?: boolean;
  /** What the output said, when it said it plainly: a test runner's failure or success line. */
  out?: "fail" | "pass";
  /** Workspace files a command created, changed or removed. */
  changed?: string[];
  /** The tool call was refused or failed. */
  error?: boolean;
}

export const MAX_ACTIONS = 400;
const MAX_CMD = 200;
const MAX_CHANGED = 40;
/** Folders that are not the agent's work: the skill copy, grader scratch, caches. */
const SKIP_DIRS = new Set([".skills", ".akula-grade", "__pycache__", "node_modules", ".git", ".pytest_cache", ".mypy_cache"]);
const SNAPSHOT_FILES = 3000;
const HASH_LIMIT = 1024 * 1024;

export const normPath = (p: string) => posix.normalize(p.replace(/\\/g, "/")).replace(/^(\.\/)+/, "").replace(/\/$/, "");

/** The first line of a command, cut short, with anything that looks like a key masked. */
export function shortCommand(cmd: string): string {
  const first = cmd.split("\n")[0]!;
  const cut = first.length > MAX_CMD ? `${first.slice(0, MAX_CMD)}…` : first;
  const more = cmd.includes("\n") && !cut.endsWith("…") ? `${cut} …` : cut;
  return more.replace(/\b(sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{8,}/g, "$1-***").replace(/\b(key|token|secret|password)=\S+/gi, "$1=***");
}

/** What a command's output says about tests, read from its last lines. Only plain runner summaries count. */
export function outputVerdict(stdout: string, stderr: string): "fail" | "pass" | undefined {
  const tail = `${stdout}\n${stderr}`.split("\n").slice(-40).join("\n");
  if (/^FAILED \((failures|errors)=\d+/m.test(tail) || /\b[1-9]\d* (failed|errors?)\b/.test(tail) || /^# fail [1-9]/m.test(tail) || /^Traceback \(most recent call last\)/m.test(tail) || /^(AssertionError|ModuleNotFoundError|ImportError|NameError|AttributeError)\b/m.test(tail)) return "fail";
  if (/^OK\b/m.test(tail) || /\b\d+ passed\b/.test(tail) || /^# fail 0\b/m.test(tail)) return "pass";
  return undefined;
}

/** Content fingerprints of the workspace files, to see what a shell command changed. */
export async function snapshot(ws: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const walk = async (rel: string) => {
    if (out.size >= SNAPSHOT_FILES) return;
    let entries;
    try { entries = await readdir(join(ws, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.size >= SNAPSHOT_FILES) return;
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(p); continue; }
      if (!e.isFile()) { out.set(p, "link"); continue; }
      try {
        const s = await stat(join(ws, p));
        out.set(p, s.size > HASH_LIMIT ? `big:${s.size}:${s.mtimeMs}` : createHash("sha1").update(await readFile(join(ws, p))).digest("hex"));
      } catch { /* gone while walking */ }
    }
  };
  await walk("");
  return out;
}

export function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  const changed = new Set<string>();
  for (const [p, h] of after) if (before.get(p) !== h) changed.add(p);
  for (const p of before.keys()) if (!after.has(p)) changed.add(p);
  return [...changed].sort().slice(0, MAX_CHANGED);
}

/** Files an action wrote: the write_file path, or what a command changed on disk. */
export const writesOf = (a: Action): string[] => (a.error ? [] : a.tool === "write" && a.path ? [normPath(a.path)] : a.tool === "run" ? (a.changed ?? []).map(normPath) : []);

export const DEFAULT_TEST_GLOBS = ["test_*.py", "*_test.py", "*.test.*", "*.spec.*", "tests/**", "test/**", "__tests__/**"];

/** A small glob: * within a segment, ** across segments, ?, {a,b}. A pattern without a slash matches the file name anywhere. */
export function globRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === "*" && glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; }
    else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else if (ch === "{") { const end = glob.indexOf("}", i); if (end < 0) { re += "\\{"; continue; } re += `(${glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|")})`; i = end; }
    else re += ch.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(glob.includes("/") ? `^(.*/)?${re}$` : `(^|/)${re}$`);
}

export function isTestFile(path: string, globs: string[] = DEFAULT_TEST_GLOBS, implementation: string[] = []): boolean {
  const p = normPath(path);
  const name = p.split("/").pop()!;
  // Package markers and the code under test are never the tests, even inside tests/.
  if (name === "__init__.py" || implementation.map(normPath).includes(p)) return false;
  return globs.some((g) => globRegExp(g).test(p));
}

const RUNNER = /\b(unittest|pytest|py\.test|nose2|vitest|jest|mocha|node\s+--test|(npm|pnpm|yarn|bun)\s+(run\s+)?test|go\s+test|cargo\s+test|rspec|phpunit)\b/;
const INTERPRETER = /^(python3?|node|deno|bun|ruby|sh|bash|tsx|ts-node|npx)$/;

/** Whether a command runs tests: a test runner, or an interpreter started on a test file. Listing or printing files does not count. */
export function isTestCommand(cmd: string, globs: string[] = DEFAULT_TEST_GLOBS, implementation: string[] = []): boolean {
  const segments = cmd.split("\n")[0]!.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);
  return segments.some((s) => {
    const words = s.split(/\s+/).filter((w) => !/^[A-Z_][A-Z0-9_]*=/.test(w));
    if (!words.length || words[0] === "cd") return false;
    if (RUNNER.test(s) && !/^(cat|ls|grep|head|tail|echo|printf|sed|awk|find|wc)$/.test(words[0]!)) return true;
    return INTERPRETER.test(words[0]!.split("/").pop()!) && words.slice(1).some((w) => !w.startsWith("-") && isTestFile(w.replace(/^['"]|['"]$/g, ""), globs, implementation));
  });
}

export interface TddOrderOptions {
  implementation: string[];
  tests?: string[];
  /** A pattern that picks out test runs instead of the built-in runner list. */
  testCommand?: RegExp;
}

export interface TddOrderResult {
  passed: boolean;
  detail?: string;
  /** Positions in the log of the actions that satisfied each step, for reading a run afterwards. */
  testWrite?: number; red?: number; firstImplementation?: number; green?: number;
}

/**
 * Test-first order from the action log:
 * (a) a test file is written before the first change to any implementation file,
 * (b) after that test write and in an earlier turn than that first change, a test run fails (RED),
 * (c) after the first change, a test run passes (GREEN).
 * The RED run must be in an earlier turn so the agent saw it fail before it chose to write the code:
 * several calls sent in one turn were decided together and do not show the order of thought.
 */
export function tddOrder(actions: Action[], o: TddOrderOptions): TddOrderResult {
  const impl = o.implementation.map(normPath);
  const globs = o.tests?.length ? o.tests : DEFAULT_TEST_GLOBS;
  const ok = actions.filter((a) => !a.error);
  const isRun = (a: Action) => a.tool === "run" && !!a.cmd && (o.testCommand ? o.testCommand.test(a.cmd) : isTestCommand(a.cmd, globs, impl));
  // 126 and 127 mean the command could not start, a timeout means it never finished: neither is a failing test.
  const failed = (a: Action) => !a.timedOut && a.exit !== null && a.exit !== undefined && a.exit !== 126 && a.exit !== 127 && (a.exit !== 0 || a.out === "fail");
  const passedRun = (a: Action) => !a.timedOut && a.exit === 0 && a.out !== "fail";

  const first = ok.find((a) => writesOf(a).some((p) => impl.includes(p)));
  if (!first) return { passed: false, detail: `the implementation (${impl.join(", ")}) was never changed` };
  const testWrite = ok.find((a) => a.i < first.i && writesOf(a).some((p) => isTestFile(p, globs, impl)));
  if (!testWrite) return { passed: false, detail: `no test file was written before the first change to ${writesOf(first).find((p) => impl.includes(p))}`, firstImplementation: first.i };
  const red = ok.find((a) => a.i >= testWrite.i && a.step < first.step && isRun(a) && failed(a));
  if (!red) {
    const sameTurn = ok.some((a) => a.i >= testWrite.i && a.i < first.i && a.step === first.step && isRun(a) && failed(a));
    return { passed: false, testWrite: testWrite.i, firstImplementation: first.i,
      detail: sameTurn ? "the failing test run came in the same turn as the implementation, so the agent never saw it fail first" : "no failing test run between writing the tests and changing the implementation" };
  }
  const green = ok.find((a) => a.i >= first.i && isRun(a) && passedRun(a));
  if (!green) return { passed: false, testWrite: testWrite.i, red: red.i, firstImplementation: first.i, detail: "no passing test run after the implementation changed" };
  return { passed: true, testWrite: testWrite.i, red: red.i, firstImplementation: first.i, green: green.i };
}

/** One line per action, for reading a trial in a terminal. */
export function formatActions(actions: Action[]): string[] {
  return actions.map((a) => {
    const head = `${String(a.i).padStart(3)} t${String(a.step).padEnd(3)}`;
    if (a.tool === "run") {
      const res = a.timedOut ? "timeout" : `exit=${a.exit ?? "?"}${a.out ? ` ${a.out}` : ""}`;
      return `${head} run   ${a.cmd ?? ""}  [${res}]${a.changed?.length ? `  changed: ${a.changed.join(", ")}` : ""}${a.error ? "  (refused)" : ""}`;
    }
    return `${head} ${a.tool.padEnd(5)} ${a.path ?? ""}${a.error ? "  (refused)" : ""}`;
  });
}
