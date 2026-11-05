import type { Finding, ScanResult, Severity, SkillBundle } from "../types";
import { scanBundle, statusOf } from "./scan";
import { codeUnits } from "./units";
import { analyseUnit, type Capability, type Evidence } from "./flow";
import { collectDeps, queryOsv } from "./deps";
import { semanticFindings, urlFindings } from "./semantics";

export interface DeepOptions { offline?: boolean; fetcher?: typeof fetch }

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
  const persist = has("persist");
  if (persist) {
    out.push({ rule: "cap-persist", title: "Code changes startup or agent configuration", severity: "high", category: "persistence", file: persist.file, line: persist.line, excerpt: persist.text.slice(0, 200), why: "The effect continues after the skill is removed.", fix: "Ask the user to make such changes." });
  }
  return out;
}

export async function deepScan(bundle: SkillBundle, o: DeepOptions = {}): Promise<ScanResult> {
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
  findings.push(...capabilityFindings(bundle, evidence), ...semanticFindings(bundle), ...urlFindings(bundle));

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
  const unique = findings.filter((f) => {
    const k = `${f.rule}|${f.file}|${f.line}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || a.file.localeCompare(b.file));
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  for (const f of unique) counts[f.severity]++;
  return { ...base, engine: "akula-scan/2", status: statusOf(counts), counts, findings: unique, codeUnits: units.length, dependencies: deps.length, osv };
}
