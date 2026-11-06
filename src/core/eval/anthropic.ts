import Anthropic from "@anthropic-ai/sdk";
import type { ModelClient, ModelSession, ToolDef, ToolResult, Turn } from "./model";

// Server-side refusal fallbacks stay off on purpose. A fallback would silently answer with a
// different model, and the measured delta would then be credited to the wrong model.
const EFFORT = "medium" as const;
const MAX_TOKENS = 16000;

function toTurn(res: Anthropic.Message): Turn {
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  const toolCalls = res.content.flatMap((b) =>
    b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input as Record<string, unknown> }] : []);
  const stop = res.stop_reason === "refusal" ? "refusal"
    : res.stop_reason === "max_tokens" ? "truncated"
    : res.stop_reason === "tool_use" ? "tool_use" : "done";
  return { text, toolCalls, stop, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
}

class AnthropicSession implements ModelSession {
  private messages: Anthropic.MessageParam[] = [];
  constructor(private client: Anthropic, private model: string, private system: string, private tools: Anthropic.Tool[]) {}

  private async send(): Promise<Turn> {
    let inTok = 0, outTok = 0;
    for (;;) {
      const res = await this.client.messages.create({
        model: this.model, max_tokens: MAX_TOKENS, system: this.system, tools: this.tools,
        tool_choice: { type: "auto" }, output_config: { effort: EFFORT }, messages: this.messages,
      });
      this.messages.push({ role: "assistant", content: res.content });
      const turn = toTurn(res);
      inTok += turn.inputTokens; outTok += turn.outputTokens;
      if (res.stop_reason !== "pause_turn") return { ...turn, inputTokens: inTok, outputTokens: outTok };
    }
  }

  start(userText: string) {
    this.messages.push({ role: "user", content: userText });
    return this.send();
  }

  continueWith(results: ToolResult[]) {
    this.messages.push({
      role: "user",
      content: results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.output, is_error: r.isError })),
    });
    return this.send();
  }
}

export function anthropicClient(model: string, apiKey?: string): ModelClient {
  const client = new Anthropic(apiKey ? { apiKey } : {});
  return {
    id: `anthropic:${model}`,
    session(system: string, tools: ToolDef[]) {
      const defs = tools.map((t): Anthropic.Tool => ({
        name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Tool.InputSchema, strict: true,
      }));
      return new AnthropicSession(client, model, system, defs);
    },
    async complete(system, prompt) {
      const res = await client.messages.create({
        model, max_tokens: MAX_TOKENS, system, output_config: { effort: EFFORT },
        messages: [{ role: "user", content: prompt }],
      });
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
      return { text, tokens: res.usage.input_tokens + res.usage.output_tokens, refused: res.stop_reason === "refusal" };
    },
  };
}
