import { anthropicClient } from "./anthropic";
import { chatClient } from "./openai";
import type { ModelClient } from "./model";

const LYBER_URL = "https://lyber-paid-acceptance-gateway-production.up.railway.app/v1";
const DEFAULT_ANTHROPIC = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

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
