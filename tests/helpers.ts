import { spawn } from "node:child_process";
import { bundleFromUpload } from "@/core/ingest/bundle";
import type { ModelClient, ModelSession, ToolCall, Turn } from "@/core/eval/model";

export const SKILL_HEAD = "---\nname: demo\ndescription: Formats release notes\n---\n";
export const bundle = (body: string, extra: { path: string; content: string }[] = []) =>
  bundleFromUpload([{ path: "SKILL.md", content: SKILL_HEAD + body }, ...extra]);

const turn = (text: string, toolCalls: ToolCall[]): Turn => ({ text, toolCalls, stop: toolCalls.length ? "tool_use" : "done", inputTokens: 10, outputTokens: 5 });

/** Test double only. It lives under tests/ so it can never produce a number shown to users. */
export function scriptedClient(id: string, plan: (system: string, prompt: string) => ToolCall[][]): ModelClient {
  return {
    id,
    session(system): ModelSession {
      let steps: ToolCall[][] = [], i = 0;
      return {
        async start(prompt) { steps = plan(system, prompt); return turn("start", steps[i++] ?? []); },
        async continueWith() { return turn("done", steps[i++] ?? []); },
      };
    },
    async complete() { return { text: "{}", tokens: 1 }; },
  };
}

/**
 * Test double only: runs a shell command in a temp workspace on the host, for fixtures this
 * file's own tests wrote. It is never used for skill code, which only runs in a real sandbox.
 */
export function hostShell(kind = "host-test"): import("@/core/eval/sandbox").Sandbox {
  return {
    kind,
    async available() { return { ok: true }; },
    exec(workspace, command, timeoutMs) {
      return new Promise((resolve) => {
        const p = spawn("/bin/sh", ["-c", command], { cwd: workspace, env: { PATH: process.env.PATH, HOME: workspace } as unknown as NodeJS.ProcessEnv });
        let stdout = "", stderr = "";
        p.stdout.on("data", (c: Buffer) => { stdout += c.toString(); });
        p.stderr.on("data", (c: Buffer) => { stderr += c.toString(); });
        const t = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
        p.on("close", (code) => { clearTimeout(t); resolve({ stdout, stderr, exitCode: code, timedOut: false }); });
      });
    },
  };
}
