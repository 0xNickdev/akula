import OpenAI from "openai";
import type { ModelClient, ModelSession, ToolDef, ToolResult, Turn } from "./model";

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

class ChatSession implements ModelSession {
  private messages: Msg[];
  constructor(private client: OpenAI, private model: string, system: string, private tools: OpenAI.Chat.Completions.ChatCompletionTool[]) {
    this.messages = [{ role: "system", content: system }];
  }

  private async send(): Promise<Turn> {
    const res = await this.client.chat.completions.create({ model: this.model, messages: this.messages, tools: this.tools });
    const choice = res.choices[0];
    if (!choice) throw new Error("Empty response from provider");
    const msg = choice.message;
    this.messages.push(msg as Msg);
    const toolCalls = (msg.tool_calls ?? []).flatMap((c) => {
      if (c.type !== "function") return [];
      let input: Record<string, unknown> = {};
      try { input = JSON.parse(c.function.arguments || "{}"); } catch { input = { __invalid_json: c.function.arguments }; }
      return [{ id: c.id, name: c.function.name, input }];
    });
    const stop = msg.refusal ? "refusal" : choice.finish_reason === "length" ? "truncated" : toolCalls.length ? "tool_use" : "done";
    return { text: msg.content ?? "", toolCalls, stop, inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 };
  }

  start(userText: string) {
    this.messages.push({ role: "user", content: userText });
    return this.send();
  }

  continueWith(results: ToolResult[]) {
    for (const r of results) this.messages.push({ role: "tool", tool_call_id: r.id, content: r.output });
    return this.send();
  }
}

/** OpenAI and every OpenAI-compatible endpoint, such as OpenRouter. */
export function chatClient(id: string, model: string, apiKey: string, baseURL?: string): ModelClient {
  // Gateways rate-limit bursts; the SDK waits and retries 429s, honouring retry-after.
  const client = new OpenAI({ apiKey, maxRetries: 8, ...(baseURL ? { baseURL } : {}) });
  return {
    id,
    session(system: string, tools: ToolDef[]) {
      const defs = tools.map((t): OpenAI.Chat.Completions.ChatCompletionTool => ({
        type: "function", function: { name: t.name, description: t.description, parameters: t.parameters as never },
      }));
      return new ChatSession(client, model, system, defs);
    },
    async complete(system, prompt) {
      const res = await client.chat.completions.create({
        model, messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
      });
      const msg = res.choices[0]?.message;
      return { text: msg?.content ?? "", tokens: res.usage?.total_tokens ?? 0, refused: Boolean(msg?.refusal) };
    },
  };
}
