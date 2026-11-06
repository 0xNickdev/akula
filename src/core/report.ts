import { formatMultiple, tokenMultiple, valueOf } from "./value";
import type { AuditNote, CompatRow, CompatStatus, EvalResult, ModelEffect, Permissions, Recommendation, Report, ScanResult } from "./types";

function compatOf(e: ModelEffect): CompatRow {
  const errorShare = e.trials ? e.erroredTrials / e.trials : 1;
  if (errorShare > 0.2) return { model: e.model, status: "broken", detail: `Failures in ${Math.round(errorShare * 100)}% of runs` };
  if (e.verdict === "inconclusive") return { model: e.model, status: "not_measured", detail: "Not enough data to draw a conclusion" };
  if (e.verdict === "harms") return { model: e.model, status: "broken", detail: "Results are worse with the skill" };
  if (e.activationRate < 0.5) return { model: e.model, status: "unstable", detail: `Skill opened in ${Math.round(e.activationRate * 100)}% of runs` };
  if (e.controlDeltaPp !== null && e.controlDeltaPp <= -15) return { model: e.model, status: "unstable", detail: "Interferes with unrelated tasks" };
  return { model: e.model, status: "stable", detail: `Skill opened in ${Math.round(e.activationRate * 100)}% of runs` };
}

function overallCompat(rows: CompatRow[]): CompatStatus {
  if (rows.length === 0 || rows.every((r) => r.status === "not_measured")) return "not_measured";
  if (rows.every((r) => r.status === "stable")) return "stable";
  if (rows.every((r) => r.status === "broken")) return "broken";
  return "unstable";
}

export function recommend(scan: ScanResult, effect: EvalResult | null): { recommendation: Recommendation; reasons: string[] } {
  const reasons: string[] = [];
  if (scan.status === "fail") {
    reasons.push(`Critical findings: ${scan.counts.critical}.`);
    return { recommendation: "avoid", reasons };
  }
  if (scan.status === "warn") reasons.push(`Findings need review: ${scan.counts.high} high, ${scan.counts.medium} medium.`);

  const measured = (effect?.effects ?? []).filter((e) => e.verdict !== "inconclusive");
  if (!effect || measured.length === 0) {
    reasons.push("Effect not measured: the report covers static analysis only.");
    return { recommendation: scan.status === "warn" ? "caution" : "unmeasured", reasons };
  }
  if (!effect.complete) reasons.push(`Run did not finish: ${effect.stoppedReason ?? "reason unknown"}.`);
  if (effect.suiteOrigin === "generated" && !effect.suiteReviewed) reasons.push("Tasks were generated and have not been reviewed by a person.");

  const multiples = measured.map(tokenMultiple).filter((m): m is number => m !== null);
  if (multiples.length > 0 && Math.max(...multiples) >= 1.5) {
    const low = Math.min(...multiples), high = Math.max(...multiples);
    reasons.push(`Costs ${low === high ? formatMultiple(low) : `${formatMultiple(low)} to ${formatMultiple(high)}`} the tokens of working without it.`);
  }
  const notNeeded = measured.filter((e) => valueOf(e).kind === "not_needed");
  if (notNeeded.length > 0) reasons.push(`Not needed on ${notNeeded.length} of ${measured.length} measured models: they solve the tasks without it.`);

  const harms = measured.filter((e) => e.verdict === "harms");
  const helps = measured.filter((e) => e.verdict === "improves");
  if (harms.length === measured.length) {
    reasons.push("On every measured model, results are worse than without the skill.");
    return { recommendation: "avoid", reasons };
  }
  if (harms.length > 0) reasons.push(`Harms results on models: ${harms.map((e) => e.model).join(", ")}.`);
  if (helps.length === 0) {
    reasons.push("Benefit not shown: the interval includes zero on every model.");
    return { recommendation: "caution", reasons };
  }
  const clean = scan.status === "pass" && harms.length === 0 && effect.complete && (effect.suiteOrigin === "human" || effect.suiteReviewed);
  if (clean) reasons.push(`Statistically significant benefit on models: ${helps.length} of ${measured.length}.`);
  return { recommendation: clean ? "use" : "caution", reasons };
}

export function buildReport(bundleHash: string, scan: ScanResult, effect: EvalResult | null, audit: AuditNote[], now = new Date()): Report {
  const rows = (effect?.effects ?? []).map(compatOf);
  const { recommendation, reasons } = recommend(scan, effect);
  const permissions: Permissions = scan.permissions;
  return {
    bundleHash, generatedAt: now.toISOString(), recommendation, reasons, security: scan, effect,
    compatibility: { overall: overallCompat(rows), rows, permissions }, audit,
  };
}
