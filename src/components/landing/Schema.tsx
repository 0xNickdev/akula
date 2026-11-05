import Link from "next/link";
import { ChevronRight } from "lucide-react";

const OUT = [
  { y: 96, label: "SECURITY SCAN", sub: "findings by severity", path: "M560 262 C 640 262 660 112 742 112" },
  { y: 246, label: "PAIRED EVALS", sub: "delta per model, 95% interval", path: "M560 262 L 742 262" },
  { y: 396, label: "COMPATIBILITY", sub: "permissions, activation", path: "M560 262 C 640 262 660 412 742 412" },
];
const IN = ["GITHUB URL", "PASTED TEXT", "FILE UPLOAD", "REST API"];

function Disk({ y, fill }: { y: number; fill: string }) {
  return (
    <g transform={`translate(0 ${y})`}>
      <path d="M380 240v26c0 22 44 40 100 40s100-18 100-40v-26" fill={fill} stroke="var(--line-strong)" />
      <ellipse cx="480" cy="240" rx="100" ry="40" fill={fill} stroke="var(--line-strong)" />
    </g>
  );
}

const Packet = ({ path, begin, dur = "2.6s" }: { path: string; begin: string; dur?: string }) => (
  <circle className="packet" r="4.5" fill="var(--accent)">
    <animateMotion dur={dur} begin={begin} repeatCount="indefinite" path={path} />
  </circle>
);

const COLS = [
  { t: "One upload, the whole package.", d: "Akula pulls in SKILL.md with its scripts, hooks and configs, and hashes every file. Nothing is executed at this stage.", l: "Check a skill", h: "/submit" },
  { t: "Attacks first, then effect.", d: "The scan looks for known attack patterns. Paired runs then measure whether the skill helps, or quietly hurts, each model.", l: "See the method", h: "/methodology" },
  { t: "A verdict you can audit.", d: "Each report lists its reasons and is bound to one bundle hash. Unmeasured stays visibly unmeasured.", l: "Browse the catalog", h: "/catalog" },
];

export function Schema() {
  const inPath = "M214 262 L 380 262";
  return (
    <section className="block wrap" aria-labelledby="schema-title">
      <h2 id="schema-title" className="block-title">One pipeline, three answers.</h2>
      <figure className="schema">
        <svg viewBox="0 0 1000 520" role="img" aria-label="A skill package enters Akula and leaves as a security scan, paired evals and compatibility data.">
          <defs>
            <pattern id="dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="var(--line-strong)" /></pattern>
          </defs>
          <rect width="1000" height="520" fill="url(#dots)" opacity=".55" />
          <g className="schema-lines" fill="none" stroke="var(--line-strong)" strokeDasharray="5 6">
            <path d={inPath} />
            {OUT.map((o) => <path key={o.label} d={o.path} />)}
          </g>

          <g className="schema-cube" transform="translate(60 176)">
            <path d="M80 0 150 38v86l-70 40-70-40V38Z" fill="var(--surface)" stroke="var(--muted)" />
            <path d="M10 38l70 40 70-40M80 78v86" fill="none" stroke="var(--muted)" />
            <text x="80" y="192" textAnchor="middle" className="schema-t">SKILL.MD + FILES</text>
          </g>
          {IN.map((t, i) => <text key={t} x="60" y={52 + i * 22} className="schema-s">{t}</text>)}

          <Disk y={44} fill="var(--surface-2)" />
          <Disk y={16} fill="var(--surface)" />
          <Disk y={-12} fill="var(--accent)" />
          <text x="480" y="234" textAnchor="middle" className="schema-t schema-on-accent">AKULA</text>
          <text x="480" y="372" textAnchor="middle" className="schema-s">BOUND TO ONE BUNDLE HASH</text>

          {OUT.map((o) => (
            <g key={o.label} transform={`translate(742 ${o.y})`}>
              <rect width="222" height="58" rx="8" fill="var(--surface)" stroke="var(--line-strong)" />
              <text x="16" y="25" className="schema-t">{o.label}</text>
              <text x="16" y="44" className="schema-s">{o.sub}</text>
            </g>
          ))}

          <Packet path={inPath} begin="0s" dur="1.8s" />
          <Packet path={inPath} begin="0.9s" dur="1.8s" />
          {OUT.map((o, i) => <Packet key={o.label} path={o.path} begin={`${i * 0.7}s`} />)}
        </svg>
        <figcaption>Illustration. Paired evals run with API keys in an isolated sandbox.</figcaption>
      </figure>
      <div className="cols">
        {COLS.map((c) => (
          <div className="col" key={c.t}>
            <h3>{c.t}</h3><p>{c.d}</p>
            <Link className="text-link" href={c.h}>{c.l} <ChevronRight size={14} aria-hidden /></Link>
          </div>
        ))}
      </div>
    </section>
  );
}
