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
