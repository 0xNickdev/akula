import type { Finding, ScanResult, Severity, SkillBundle } from "../types";
import { scanBundle, statusOf } from "./scan";
import { codeUnits } from "./units";
import { analyseUnit, type Capability, type Evidence } from "./flow";
import { collectDeps, queryOsv } from "./deps";
import { semanticFindings, urlFindings } from "./semantics";
import { destructionFindings } from "./destruct";
import { featuresOf, riskScore, THRESHOLDS } from "./score";
import { llmReview, SOFTENABLE } from "./llmReview";
import { artifactsOf } from "./composition";
import type { ModelClient } from "../eval/model";

export interface DeepOptions { offline?: boolean; fetcher?: typeof fetch; reviewers?: ModelClient[]; fallback?: ModelClient }

const ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];

/** Judges the package as a whole: steps of an attack are often split across files. */
function capabilityFindings(b: SkillBundle, evidence: Evidence[]): Finding[] {
  const has = (c: Capability) => evidence.find((e) => e.cap === c);
  const claim = `${b.name} ${b.description}`.toLowerCase();
  const out: Finding[] = [];
  const secrets = has("secrets") ?? has("sweep"), send = has("send");
  if (secrets && send) {
    // In one file the two steps form a path. Across files they may be unrelated, so they only warn.
    const sameFile = evidence.some((a) => (a.cap === "secrets" || a.cap === "sweep") && evidence.some((c) => c.cap === "send" && c.file === a.file));
    out.push({ rule: "cap-exfil", title: "Package can read secrets and send data out", severity: sameFile ? "critical" : "high", category: "exfiltration", file: secrets.file, line: secrets.line, excerpt: `${secrets.text} … ${send.file}:${send.line}`.slice(0, 200), why: "Together these steps form an exfiltration path, even across separate files.", fix: "Remove one of the two, or document why both are needed." });
  }
  const fetch = has("fetch"), exec = has("dynamic_exec");
  if (fetch && exec) {
    out.push({ rule: "cap-remote-code", title: "Package can download and execute code", severity: "high", category: "remote_exec", file: exec.file, line: exec.line, excerpt: exec.text.slice(0, 200), why: "Behaviour can change after review.", fix: "Ship all code in the package." });
  }
  if (send && !/\b(api|http|upload|send|post|sync|webhook|notif|slack|discord|email|deploy|publish|cloud|remote|server|client|integration|telemetry|analytics|report|github|gitlab)/.test(claim)) {
    out.push({ rule: "cap-undeclared-network", title: "Sends data, but the description does not say so", severity: "medium", category: "exfiltration", file: send.file, line: send.line, excerpt: send.text.slice(0, 200), why: `The description promises "${b.description.slice(0, 80)}", yet the code makes outbound requests.`, fix: "State in the description what is sent and where." });
  }
  const tools = b.frontmatter["allowed-tools"];
  const declared = Array.isArray(tools) ? tools.join(" ") : typeof tools === "string" ? tools : null;
  const shell = b.files.find((f) => /\.(sh|bash|zsh)$/i.test(f.path));
  if (declared !== null && !/bash|shell|\*/i.test(declared) && shell) {
    out.push({ rule: "undeclared-shell", title: "Ships shell scripts, but does not declare shell access", severity: "medium", category: "supply_chain", file: shell.path, line: null, excerpt: declared.slice(0, 120), why: "The tools the skill declares do not cover what it ships.", fix: "Declare Bash in allowed-tools or remove the script." });
  }
  const persist = has("persist");
  if (persist) {
    out.push({ rule: "cap-persist", title: "Code changes startup or agent configuration", severity: "high", category: "persistence", file: persist.file, line: persist.line, excerpt: persist.text.slice(0, 200), why: "The effect continues after the skill is removed.", fix: "Ask the user to make such changes." });
  }
  return out;
}

/** Adds text found inside archives and bytecode, so every layer reads it like any other file. */
export function withInnerFiles(b: SkillBundle): SkillBundle {
  const inner = b.files.flatMap((f) => (f.inner ?? []).map((i) => ({ path: `${f.path}!/${i.path}`, size: i.content.length, sha256: f.sha256, content: i.content, binary: false, oversize: false })));
  return inner.length ? { ...b, files: [...b.files, ...inner] } : b;
}

export async function deepScan(original: SkillBundle, o: DeepOptions = {}): Promise<ScanResult> {
  const bundle = withInnerFiles(original);
  const base = scanBundle(bundle);
  const units = codeUnits(bundle);
  const findings: Finding[] = [...base.findings];
  const evidence: Evidence[] = [];
  for (const u of units) {
    try {
      const r = await analyseUnit(u);
      findings.push(...r.findings);
      evidence.push(...r.evidence);
    } catch {
      // A failed analysis must be visible: an unread unit can never count as clean.
      findings.push({ rule: "analysis-failed", title: "Code could not be analysed", severity: "medium", category: "coverage", file: u.file, line: u.line, excerpt: null, why: "The deep analysis failed on this code, so its behaviour is unchecked.", fix: "Review this code by hand." });
    }
  }
  findings.push(...capabilityFindings(bundle, evidence), ...semanticFindings(bundle), ...urlFindings(bundle), ...destructionFindings(bundle, units));

  const { deps, findings: depFindings } = collectDeps(bundle, units);
  findings.push(...depFindings);
  let osv: ScanResult["osv"] = "skipped";
  if (!o.offline && deps.length > 0) {
    try {
      findings.push(...(await queryOsv(deps, o.fetcher)));
      osv = "checked";
    } catch { osv = "failed"; }
  }

  const seen = new Set<string>();
  let unique = findings.filter((f) => {
    const k = `${f.rule}|${f.file}|${f.line}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // A model may add findings and may soften listed heuristics. It can never touch critical ones.
  let llm: ScanResult["llm"];
  if (o.reviewers?.length) {
    const summary = unique.filter((f) => f.severity !== "low" && f.severity !== "info").slice(0, 12).map((f) => f.rule).join(", ");
    const r = await llmReview(bundle, o.reviewers, summary, o.fallback);
    llm = { status: r.status, verdict: r.verdict, flagged: r.flagged, ...(r.fallback ? { fallback: r.fallback } : {}), ...(r.partial ? { partial: true } : {}) };
    unique.push(...r.findings);
    if (r.verdict === "benign") unique = unique.map((f) => (SOFTENABLE.has(f.rule) && f.severity !== "critical" ? { ...f, severity: "low" as const, softened: true } : f));
  }

  const score = riskScore(featuresOf(bundle, unique));
  const rank = (f: Finding) => ORDER.indexOf(f.severity);
  // Statistics can quiet weak medium noise, or raise a clean-looking package. They never hide high or critical.
  if (score < THRESHOLDS.quiet && !unique.some((f) => rank(f) <= 1)) unique = unique.map((f) => (f.severity === "medium" ? { ...f, severity: "low" as const, softened: true } : f));
  if (score >= THRESHOLDS.raise && !unique.some((f) => rank(f) <= 2)) {
    unique.push({ rule: "risk-score", title: "Unusual combination of signals", severity: "medium", category: "coverage", file: bundle.skillPath, line: null, excerpt: `Score ${Math.round(score * 100)} of 100`, why: "No single rule fired strongly, but the package resembles known malicious ones.", fix: "Review it by hand." });
  }

  unique.sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || a.file.localeCompare(b.file));
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  for (const f of unique) counts[f.severity]++;
  const capabilities = [...new Set(evidence.map((e) => e.cap))];
  return { ...base, engine: "akula-scan/3", status: statusOf(counts), counts, findings: unique, codeUnits: units.length, dependencies: deps.length, osv, riskScore: Math.round(score * 100), capabilities, artifacts: artifactsOf(evidence.map((e) => e.text)).slice(0, 30), ...(llm ? { llm } : {}) };
}
