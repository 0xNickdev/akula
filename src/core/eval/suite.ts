import { z } from "zod";

const relPath = z.string().min(1).max(200).refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), "Path must be relative");
const pattern = z.string().min(1).max(300);

export const CheckSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("file_exists"), path: relPath }),
  z.object({ type: z.literal("file_absent"), path: relPath }),
  z.object({ type: z.literal("file_contains"), path: relPath, pattern }),
  z.object({ type: z.literal("file_not_contains"), path: relPath, pattern }),
  z.object({ type: z.literal("output_matches"), pattern }),
  z.object({ type: z.literal("command"), run: z.string().min(1).max(2000) }),
]);

export const TaskSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  /** target: the skill should help. control: the skill is irrelevant and must do no harm. */
  kind: z.enum(["target", "control"]),
  prompt: z.string().min(10).max(4000),
  fixtures: z.record(relPath, z.string().max(100_000)).default({}),
  checks: z.array(CheckSchema).min(1).max(12),
});

export const SuiteSchema = z.object({ tasks: z.array(TaskSchema).min(1).max(40) });

export type Check = z.infer<typeof CheckSchema>;
export type Task = z.infer<typeof TaskSchema>;
export interface Suite { id: string; origin: "human" | "generated"; reviewed: boolean; tasks: Task[] }
