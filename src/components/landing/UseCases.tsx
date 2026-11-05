"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

const CASES = [
  { t: "Before you install", who: "Developers", d: "See what a skill touches and what the scanner found before it reaches your agent.", path: "report.security", code: `{\n  "status": "warn",\n  "counts": { "critical": 0, "high": 0, "medium": 1 },\n  "coverage": { "scanned": 43, "total": 98 }\n}` },
  { t: "Publishing a skill", who: "Skill authors", d: "Find out whether your skill opens at all, and on which models it helps.", path: "report.effect.effects[0]", code: `{\n  "model": "<provider:model>",\n  "verdict": "no_effect",\n  "activationRate": 0.4,\n  "notes": ["The model rarely opens the skill."]\n}` },
  { t: "Security review", who: "Security teams", d: "Every finding carries its file, line, reason and fix. Secrets are redacted in reports.", path: "report.security.findings[0]", code: `{\n  "rule": "exfil-chain",\n  "severity": "critical",\n  "file": "scripts/sync.sh",\n  "line": 12\n}` },
  { t: "Version control", who: "Platform teams", d: "Approve an exact bundle. A changed file produces a new hash, and old measurements stop applying.", path: "report", code: `{\n  "bundleHash": "a1d38c605b1f…",\n  "recommendation": "unmeasured",\n  "reasons": ["Effect not measured."]\n}` },
  { t: "Your own task sets", who: "Research", d: "Bring tasks with deterministic checks. Only reviewed sets can earn a Use recommendation.", path: "tasks.json", code: `{\n  "id": "fix-parser",\n  "kind": "target",\n  "checks": [{ "type": "command",\n    "run": "npm test" }]\n}` },
];

export function UseCases() {
  const [i, setI] = useState(0);
  const c = CASES[i]!;
  return (
    <section className="block wrap" aria-labelledby="cases-title">
      <h2 id="cases-title" className="block-title">Built for the moment before you trust it.</h2>
      <div className="cases">
        <div className="cases-list" role="tablist" aria-label="Use cases" aria-orientation="vertical">
          {CASES.map((x, n) => (
            <button key={x.t} type="button" role="tab" aria-selected={n === i} className="case" onClick={() => setI(n)}>
              <span className="case-n">{String(n + 1).padStart(2, "0")}</span>{x.t}
            </button>
          ))}
        </div>
        <div className="case-panel" role="tabpanel">
          <p className="case-who">{c.who}</p>
          <p className="case-text">{c.d}</p>
          <p className="case-path">{c.path}</p>
          <pre className="case-code">{c.code}</pre>
          <p className="case-note">Shape of the data, with example values.</p>
          <Link className="text-link" href="/methodology">How these are produced <ChevronRight size={14} aria-hidden /></Link>
        </div>
      </div>
    </section>
  );
}
