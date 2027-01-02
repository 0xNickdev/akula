import { z } from "zod";

const Effect = z.object({
  model: z.string().min(1).max(200),
  verdict: z.enum(["improves", "harms", "no_effect", "inconclusive"]),
  deltaPp: z.number(), ciLowPp: z.number(), ciHighPp: z.number(),
  baselineRate: z.number().min(0).max(1), skillRate: z.number().min(0).max(1),
  controlDeltaPp: z.number().nullable(),
  activationRate: z.number().min(0).max(1),
  tasks: z.number().int().min(0), trials: z.number().int().min(0), erroredTrials: z.number().int().min(0),
  discriminativeTasks: z.number().int().min(0),
  tokensBaseline: z.number().min(0), tokensSkill: z.number().min(0),
  notes: z.array(z.string().max(500)).max(20),
  process: z.object({ tasks: z.number().int().min(0), baselineRate: z.number().min(0).max(1), skillRate: z.number().min(0).max(1) }).optional(),
});

const Example = z.object({
  taskId: z.string().max(60), model: z.string().max(200), kind: z.enum(["helped", "hurt"]),
  prompt: z.string().max(400), baselineRate: z.number(), skillRate: z.number(),
});

export const EvalResultSchema = z.object({
  suiteId: z.string().min(1).max(100),
  suiteOrigin: z.enum(["human", "generated"]),
  suiteReviewed: z.boolean(),
  reps: z.number().int().min(1),
  sandbox: z.string().max(100),
  complete: z.boolean(),
  stoppedReason: z.string().max(500).nullable(),
  effects: z.array(Effect).min(1).max(20),
  examples: z.array(Example).max(50),
  tokensUsed: z.number().min(0),
  costUsd: z.number().min(0).optional(),
  tasks: z.array(z.object({ id: z.string().max(60), kind: z.enum(["target", "control"]), prompt: z.string().max(4000) })).max(40).optional(),
});

export const EvalImportSchema = z.object({
  bundleHash: z.string().regex(/^[0-9a-f]{64}$/),
  result: EvalResultSchema,
});
