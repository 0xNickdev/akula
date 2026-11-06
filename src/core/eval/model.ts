export interface ToolDef {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
}
export interface ToolCall { id: string; name: string; input: Record<string, unknown> }
export interface ToolResult { id: string; output: string; isError: boolean }
export type TurnStop = "tool_use" | "done" | "refusal" | "truncated";
export interface Turn { text: string; toolCalls: ToolCall[]; stop: TurnStop; inputTokens: number; outputTokens: number }

/** One conversation. Provider history stays inside, so thinking blocks replay unchanged. */
export interface ModelSession {
  start(userText: string): Promise<Turn>;
  continueWith(results: ToolResult[]): Promise<Turn>;
}

export interface ModelClient {
  /** Stable id such as anthropic:claude-opus-5-5. */
  id: string;
  session(system: string, tools: ToolDef[]): ModelSession;
  /** Single-shot text completion, used for suite generation and text audit. */
  complete(system: string, prompt: string): Promise<{ text: string; tokens: number; refused?: boolean }>;
}
