import type { ModelEffect } from "./types";

/** At or above this baseline success rate there is nothing left for a skill to add. */
export const NOT_NEEDED_RATE = 0.95;

/** How many times more tokens a task takes with the skill. Null when the baseline has no data. */
export function tokenMultiple(e: ModelEffect): number | null {
  return e.tokensBaseline > 0 && e.tokensSkill > 0 ? e.tokensSkill / e.tokensBaseline : null;
}

export const formatMultiple = (m: number) => `${m.toFixed(1)}×`;

export type ValueKind = "pays" | "not_needed" | "unproven" | "harms" | "unknown";

/** Weighs the measured gain against its token cost. Prices differ by provider, so tokens are the honest unit. */
export function valueOf(e: ModelEffect): { kind: ValueKind; line: string } {
  const m = tokenMultiple(e);
  const cost = m === null ? "token cost unknown" : `${formatMultiple(m)} the tokens`;
  if (e.verdict === "inconclusive") return { kind: "unknown", line: "Not enough data to weigh gain against cost." };
  if (e.verdict === "harms") return { kind: "harms", line: `Worse results at ${cost}.` };
  if (e.verdict === "improves") return { kind: "pays", line: `${Math.round(e.deltaPp)} points more tasks solved, at ${cost}.` };
  if (e.baselineRate >= NOT_NEEDED_RATE) return { kind: "not_needed", line: `Solves ${Math.round(e.baselineRate * 100)}% of tasks without the skill, which only adds cost: ${cost}.` };
  return { kind: "unproven", line: `No proven gain, at ${cost}.` };
}
