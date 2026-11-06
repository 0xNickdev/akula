import type { ValueKind } from "@/core/value";
import type { CompatStatus, EffectVerdict, FindingCategory, Recommendation, ScanResult, Severity } from "@/core/types";

export type Tone = "good" | "warn" | "bad" | "none";

export const REC: Record<Recommendation, { label: string; tone: Tone }> = {
  use: { label: "Use", tone: "good" },
  caution: { label: "Use with caution", tone: "warn" },
  avoid: { label: "Do not use", tone: "bad" },
  unmeasured: { label: "Effect not measured", tone: "none" },
};

/** "No findings" is used only when the list is really empty, so the card and the report always agree. */
export function scanSummary(scan: ScanResult): { label: string; tone: Tone } {
  const total = scan.findings.length;
  if (total === 0) return { label: "No findings", tone: "good" };
  if (scan.status === "fail") return { label: `Critical: ${scan.counts.critical} of ${total}`, tone: "bad" };
  if (scan.status === "warn") return { label: `Findings: ${total}`, tone: "warn" };
  return { label: `Low risk: ${total}`, tone: "none" };
}

export const EFFECT: Record<EffectVerdict, { label: string; tone: Tone }> = {
  improves: { label: "Helps", tone: "good" },
  harms: { label: "Harms", tone: "bad" },
  no_effect: { label: "Effect not shown", tone: "warn" },
  inconclusive: { label: "Not enough data", tone: "none" },
};

export const VALUE: Record<ValueKind, { label: string; tone: Tone }> = {
  pays: { label: "Proven gain", tone: "good" },
  not_needed: { label: "Not needed", tone: "warn" },
  unproven: { label: "Unproven", tone: "warn" },
  harms: { label: "Harms", tone: "bad" },
  unknown: { label: "Unknown", tone: "none" },
};

export const COMPAT: Record<CompatStatus, { label: string; tone: Tone }> = {
  stable: { label: "Stable", tone: "good" },
  unstable: { label: "Unstable", tone: "warn" },
  broken: { label: "Breaks", tone: "bad" },
  not_measured: { label: "Not measured", tone: "none" },
};

export const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  critical: { label: "Critical", tone: "bad" },
  high: { label: "High", tone: "bad" },
  medium: { label: "Medium", tone: "warn" },
  low: { label: "Low", tone: "none" },
  info: { label: "Info", tone: "none" },
};

export const CATEGORY: Record<FindingCategory, string> = {
  injection: "Prompt injection", exfiltration: "Data leak", remote_exec: "Remote code execution",
  persistence: "Persistence", destructive: "Destructive commands", privilege: "Privileges",
  obfuscation: "Obfuscation", secrets: "Secrets", supply_chain: "Supply chain", coverage: "Coverage",
};

/** anthropic:claude-opus-5-5 becomes opus-5-5, which fits a card. */
export const shortModel = (id: string) => id.replace(/^[a-z]+:/, "").replace(/^claude-/, "").replace(/^[\w-]+\//, "");

export const signedPp = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n))}`;
