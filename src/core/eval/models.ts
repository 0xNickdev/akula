import { anthropicClient } from "./anthropic";
import { chatClient } from "./openai";
import type { ModelClient } from "./model";

const LYBER_URL = "https://lyber-paid-acceptance-gateway-production.up.railway.app/v1";
const DEFAULT_ANTHROPIC = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

/** US dollars per million tokens. Anthropic prices from the published price table; Lyber from its model page. */
const PRICES: Record<string, { input: number; output: number }> = {
  "anthropic:claude-opus-5-5": { input: 4, output: 20 },
  "anthropic:claude-sonnet-5-5": { input: 2, output: 10 },
  "anthropic:claude-sonnet-5-6": { input: 2, output: 10 },
  "anthropic:claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "lyber:deepseek-v4.1-flash-1017-abliterated": { input: 0.29, output: 0.99 },
};
// An unknown model is assumed to be expensive, so a missing price can only stop a run early, never overspend.
const UNKNOWN_PRICE = { input: 10, output: 50 };
export const priceOf = (spec: string) => PRICES[spec] ?? UNKNOWN_PRICE;
export const costUsd = (spec: string, inputTokens: number, outputTokens: number) => {
  const p = priceOf(spec);
  return (inputTokens * p.input + outputTokens * p.output) / 1e6;
};

export function configuredModelIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const explicit = (env.AKULA_EVAL_MODELS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (explicit.length > 0) return explicit;
  return env.ANTHROPIC_API_KEY ? DEFAULT_ANTHROPIC.map((m) => `anthropic:${m}`) : [];
}

export function createClient(spec: string, env: NodeJS.ProcessEnv = process.env): ModelClient {
  const i = spec.indexOf(":");
  const provider = spec.slice(0, i), model = spec.slice(i + 1);
  if (i < 1 || !model) throw new Error(`Invalid model format "${spec}". Expected provider:model`);
  if (provider === "anthropic") return anthropicClient(model, env.ANTHROPIC_API_KEY || undefined);
  if (provider === "openai") {
    if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
    return chatClient(spec, model, env.OPENAI_API_KEY);
  }
  if (provider === "openrouter") {
    if (!env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is not set");
    return chatClient(spec, model, env.OPENROUTER_API_KEY, "https://openrouter.ai/api/v1");
  }
  if (provider === "lyber") {
    if (!env.LYBER_API_KEY) throw new Error("LYBER_API_KEY is not set");
    return chatClient(spec, model, env.LYBER_API_KEY, env.LYBER_BASE_URL || LYBER_URL);
  }
  throw new Error(`Unknown provider "${provider}"`);
}
