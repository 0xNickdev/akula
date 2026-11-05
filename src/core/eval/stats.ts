import type { EffectVerdict } from "../types";

export const MIN_TASKS = 5;
export const MIN_REPS = 2;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export interface PairedTask { baseline: number; skill: number }

/** Bootstrap over tasks: trials within a task are correlated, so the task is the resampling unit. */
export function pairedBootstrap(pairs: PairedTask[], iterations = 5000, seed = 1337) {
  const diffs = pairs.map((p) => p.skill - p.baseline);
  const delta = mean(diffs);
  if (diffs.length === 0) return { delta: 0, low: 0, high: 0 };
  const rand = mulberry32(seed);
  const samples: number[] = new Array(iterations);
  for (let i = 0; i < iterations; i++) {
    let s = 0;
    for (let j = 0; j < diffs.length; j++) s += diffs[Math.floor(rand() * diffs.length)]!;
    samples[i] = s / diffs.length;
  }
  samples.sort((a, b) => a - b);
  return { delta, low: samples[Math.floor(iterations * 0.025)]!, high: samples[Math.floor(iterations * 0.975)]! };
}

/** The word "improves" is reserved for an interval that excludes zero. */
export function verdictOf(low: number, high: number, tasks: number, reps: number, errorShare: number): EffectVerdict {
  if (tasks < MIN_TASKS || reps < MIN_REPS || errorShare > 0.2) return "inconclusive";
  if (low > 0) return "improves";
  if (high < 0) return "harms";
  return "no_effect";
}
