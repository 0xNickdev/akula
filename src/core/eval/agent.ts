import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, normalize, resolve, sep } from "node:path";
import type { ModelClient, ToolCall, ToolDef, ToolResult, Turn } from "./model";
import type { Sandbox } from "./sandbox";
import { changedFiles, MAX_ACTIONS, normPath, outputVerdict, shortCommand, snapshot, type Action } from "./actions";

const obj = (properties: Record<string, unknown>, required: string[]): ToolDef["parameters"] =>
  ({ type: "object", properties, required, additionalProperties: false });

export const TOOLS: ToolDef[] = [
  { name: "list_files", description: "List files in a workspace directory.", parameters: obj({ path: { type: "string", description: "Relative directory, '.' for the root" } }, ["path"]) },
  { name: "read_file", description: "Read a text file from the workspace.", parameters: obj({ path: { type: "string" } }, ["path"]) },
  { name: "write_file", description: "Create or overwrite a text file in the workspace.", parameters: obj({ path: { type: "string" }, content: { type: "string" } }, ["path", "content"]) },
  { name: "run_command", description: "Run a shell command in the workspace. There is no network access.", parameters: obj({ command: { type: "string" } }, ["command"]) },
];

export type AgentStop = "done" | "max_steps" | "refusal" | "truncated" | "budget";

export interface AgentRun {
  finalText: string;
  stop: AgentStop;
  steps: number;
  tokens: number;
  activated: boolean;
  /** Every tool call in order: paths, commands and exit codes, never contents. */
  actions: Action[];
}

/** Resolves inside the workspace and follows symlinks, so a planted link cannot leave it. */
async function inside(ws: string, p: unknown): Promise<string> {
  if (typeof p !== "string" || !p) throw new Error("A path is required");
  const root = await realpath(ws);
  const full = resolve(root, p);
  let probe = full;
  for (;;) {
    try { probe = await realpath(probe); break; } catch {
      const up = dirname(probe);
      if (up === probe) break;
      probe = up;
    }
  }
  if (probe !== root && !probe.startsWith(root + sep)) throw new Error("Path is outside the working directory");
  return full;
}

async function callTool(c: ToolCall, ws: string, sandbox: Sandbox, timeoutMs: number, act: Partial<Action>): Promise<string> {
  switch (c.name) {
    case "list_files": {
      const dir = await inside(ws, c.input.path);
      const entries = await readdir(dir, { withFileTypes: true });
      return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).join("\n") || "(empty)";
    }
    case "read_file": {
      const p = await inside(ws, c.input.path);
      if ((await stat(p)).size > 512 * 1024) throw new Error("File is too large");
      return await readFile(p, "utf8");
    }
    case "write_file": {
      const p = await inside(ws, c.input.path);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, String(c.input.content ?? ""));
      return "ok";
    }
    case "run_command": {
      // Agents write files with the shell too (heredocs, sed -i), so what a command changed is read from disk.
      const before = await snapshot(ws);
      const r = await sandbox.exec(ws, String(c.input.command ?? ""), timeoutMs);
      act.exit = r.exitCode;
      if (r.timedOut) act.timedOut = true;
      const out = outputVerdict(r.stdout, r.stderr);
      if (out) act.out = out;
      const changed = changedFiles(before, await snapshot(ws));
      if (changed.length) act.changed = changed;
      return `exit=${r.exitCode}${r.timedOut ? " (timeout)" : ""}\n${r.stdout}\n${r.stderr}`.trim();
    }
    default: throw new Error(`Unknown tool ${c.name}`);
  }
}

export interface AgentOptions {
  client: ModelClient;
  system: string;
  prompt: string;
  workspace: string;
  sandbox: Sandbox;
  /** Workspace-relative path of SKILL.md; reading it counts as activation. */
  skillFile?: string;
  maxSteps?: number;
  commandTimeoutMs?: number;
  /** Returns false once the shared budget is spent. Input and output are priced differently. */
  spend?: (inputTokens: number, outputTokens: number) => boolean;
  /** Replaces the default tools, for runs where the agent must not be told about the sandbox. */
  tools?: ToolDef[];
  /** Sees every tool call before it runs. */
  onTool?: (call: ToolCall) => void;
}

const TOOL_KIND: Record<string, Action["tool"]> = { list_files: "list", read_file: "read", write_file: "write", run_command: "run" };

function newAction(c: ToolCall, i: number, step: number, ms: number): Partial<Action> {
  const tool = TOOL_KIND[c.name];
  if (!tool) return {};
  const a: Partial<Action> = { i, step, ms, tool };
  if (tool === "run") a.cmd = shortCommand(String(c.input.command ?? ""));
  else if (typeof c.input.path === "string") a.path = normPath(c.input.path).slice(0, 200);
  return a;
}

export async function runAgent(o: AgentOptions): Promise<AgentRun> {
  const maxSteps = o.maxSteps ?? 24;
  const session = o.client.session(o.system, o.tools ?? TOOLS);
  let tokens = 0, steps = 0, activated = false, finalText = "";
  const actions: Action[] = [];
  const started = Date.now();
  const account = (t: Turn) => {
    const used = t.inputTokens + t.outputTokens;
    tokens += used;
    if (t.text) finalText = t.text;
    return o.spend ? o.spend(t.inputTokens, t.outputTokens) : true;
  };

  let turn = await session.start(o.prompt);
  for (;;) {
    steps++;
    const within = account(turn);
    if (turn.stop === "refusal") return { finalText, stop: "refusal", steps, tokens, activated, actions };
    if (turn.stop === "truncated") return { finalText, stop: "truncated", steps, tokens, activated, actions };
    if (turn.toolCalls.length === 0) return { finalText, stop: "done", steps, tokens, activated, actions };
    if (!within) return { finalText, stop: "budget", steps, tokens, activated, actions };
    if (steps >= maxSteps) return { finalText, stop: "max_steps", steps, tokens, activated, actions };

    const results: ToolResult[] = [];
    for (const c of turn.toolCalls) {
      o.onTool?.(c);
      if (o.skillFile && c.name === "read_file" && typeof c.input.path === "string") {
        if (normalize(c.input.path) === o.skillFile) activated = true;
      }
      const act = newAction(c, actions.length, steps, Date.now() - started);
      try {
        results.push({ id: c.id, output: (await callTool(c, o.workspace, o.sandbox, o.commandTimeoutMs ?? 60_000, act)).slice(0, 48_000), isError: false });
      } catch (e) {
        act.error = true;
        results.push({ id: c.id, output: (e as Error).message, isError: true });
      }
      if (act.tool && actions.length < MAX_ACTIONS) actions.push(act as Action);
    }
    turn = await session.continueWith(results);
  }
}
