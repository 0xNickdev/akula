import type { Finding, SkillBundle } from "../types";
import weights from "./weights.json";

export const FEATURES = ["bias", "critical", "high", "medium", "low", "flow", "cap", "nl", "dep", "url", "entropy", "nonAscii", "longLines", "importMix", "mismatch", "scripts", "size"] as const;
export type Features = Record<(typeof FEATURES)[number], number>;

function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

const log1 = (n: number) => Math.log1p(n);

/** Numbers that describe a package, including statistics no single rule would notice. */
export function featuresOf(b: SkillBundle, findings: Finding[]): Features {
  const text = b.files.map((f) => f.content ?? "").join("\n").slice(0, 400_000);
  const lines = text.split("\n");
  const sev = (s: string) => findings.filter((f) => f.severity === s).length;
  const rule = (re: RegExp) => findings.filter((f) => re.test(f.rule)).length;
  const blobs = [...text.matchAll(/[A-Za-z0-9+/=_-]{40,}/g)].slice(0, 50).map((m) => entropy(m[0]));
  const mix = ["socket", "subprocess", "base64", "ctypes", "marshal", "pickle", "crypt", "urllib", "child_process"].filter((w) => new RegExp(`\\b(import|require\\(['"\`]|from)\\s*${w}`).test(text)).length;
  return {
    bias: 1, critical: log1(sev("critical")), high: log1(sev("high")), medium: log1(sev("medium")), low: log1(sev("low")),
    flow: log1(rule(/^flow-/)), cap: log1(rule(/^cap-/)), nl: log1(rule(/^(nl-|inj-|hidden)/)), dep: log1(rule(/^(dep-|typosquat|install-hook)/)), url: log1(rule(/^url-/) + rule(/^exfil-host/)),
    entropy: blobs.length ? Math.max(...blobs) / 6 : 0,
    nonAscii: Math.min(1, ((text.match(/[^\x00-\x7F]/g)?.length ?? 0) / Math.max(text.length, 1)) * 20),
    longLines: Math.min(1, (lines.filter((l) => l.length > 400).length / Math.max(lines.length, 1)) * 20),
    importMix: mix / 4, mismatch: rule(/undeclared/) > 0 ? 1 : 0,
    scripts: log1(b.files.filter((f) => /\.(sh|py|js|mjs|ts|ps1)$/i.test(f.path)).length), size: log1(text.length / 1000),
  };
}

/** Probability-like score from a logistic model fitted on labelled skills (see src/cli/train.ts). */
export function riskScore(f: Features): number {
  const w = weights.weights as Record<string, number>;
  const z = FEATURES.reduce((s, k) => s + (w[k] ?? 0) * f[k], 0);
  return 1 / (1 + Math.exp(-z));
}

export const THRESHOLDS = { quiet: weights.quiet, raise: weights.raise };
