import Link from "next/link";
import { Bot, ChevronRight, Code2, FileUp, GitBranch, Link2, Terminal, TextCursorInput } from "lucide-react";
import { db } from "@/db";
import { X_URL } from "@/lib/site";
import { RULES } from "@/core/scan/rules";
import type { ScanResult } from "@/core/types";
import { Fin } from "@/components/Fin";
import { Hero, type HeroStats } from "@/components/landing/Hero";
import { ScrollStory } from "@/components/landing/ScrollStory";
import { Schema } from "@/components/landing/Schema";
import { Setup } from "@/components/landing/Setup";
import { UseCases } from "@/components/landing/UseCases";

export const dynamic = "force-dynamic";

function loadStats(): HeroStats {
  const d = db();
  const rows = d.prepare(`SELECT s.author, sc.result FROM skills s JOIN scans sc ON sc.version_id = s.latest_version_id WHERE s.published = 1`).all() as { author: string | null; result: string }[];
  const files = rows.reduce((n, r) => n + (JSON.parse(r.result) as ScanResult).coverage.scanned, 0);
  const authors = [...new Set(rows.map((r) => r.author).filter((a): a is string => Boolean(a)))].slice(0, 4);
  return { skills: rows.length, files, rules: RULES.length, authors };
}

const SOURCES = [
  { icon: GitBranch, kind: "Link", name: "GitHub repository" },
  { icon: Link2, kind: "Link", name: "Skill folder" },
  { icon: TextCursorInput, kind: "Paste", name: "SKILL.md text" },
  { icon: FileUp, kind: "Upload", name: "Skill files" },
  { icon: Code2, kind: "HTTP", name: "REST API" },
  { icon: Terminal, kind: "CLI", name: "Akula CLI" },
  { icon: Bot, kind: "Prompt", name: "Your coding agent" },
];

const CHECKS = [
  { name: "Security scan", id: "report.security", what: "Injections, hidden text, remote code, secrets, persistence", state: "Runs on every submission" },
  { name: "Measured effect", id: "report.effect", what: "With and without the skill, 95% interval per model", state: "Measured on selected skills, not on every submission" },
  { name: "Compatibility", id: "report.compatibility", what: "Permissions, activation and stability on each model", state: "Permissions always, the rest after measuring" },
  { name: "Text review", id: "report.audit", what: "Clarity and contradictions, as an explanation only", state: "Never changes the verdict" },
];

const FOOT = [
  { t: "Product", l: [["Catalog", "/catalog"], ["Check a skill", "/submit"]] },
  { t: "Learn", l: [["Methodology", "/methodology"], ["Set it up", "/#setup"]] },
  { t: "Follow", l: [["X", X_URL]] },
];

export default function Home() {
  return (
    <>
      <Hero stats={loadStats()} />
      <ScrollStory />
      <Schema />

      <section className="block wrap" aria-labelledby="sources-title">
        <h2 id="sources-title" className="block-title">Works the way you work.</h2>
        <p className="block-lede">Send a skill from wherever it lives. Skill code is never run during a scan.</p>
        <ul className="tiles">
          {SOURCES.map((s) => (
            <li className="tile" key={s.name}><s.icon size={20} aria-hidden /><span className="tile-kind">{s.kind}</span><p>{s.name}</p></li>
          ))}
        </ul>
      </section>

      <Setup />

      <section className="block wrap" aria-labelledby="checks-title">
        <h2 id="checks-title" className="block-title">Four checks. No black box.</h2>
        <p className="block-lede">Every part of a report says what it measured and what it cannot tell you.</p>
        <div className="rows">
          {CHECKS.map((c) => (
            <div className="row" key={c.name}>
              <div><h3>{c.name}</h3><code>{c.id}</code></div>
              <p>{c.what}</p>
              <p className="row-state">{c.state}</p>
            </div>
          ))}
        </div>
        <Link className="button" href="/methodology">Read the methodology</Link>
      </section>

      <UseCases />

      <section className="wrap cta-wrap" aria-labelledby="cta-title">
        <div className="cta">
          <div>
            <h2 id="cta-title">Bring your skill.</h2>
            <p>A static report takes seconds and runs none of your code. Skills from public GitHub repositories are then measured and join the catalog.</p>
            <div className="cta-actions">
              <Link className="button button-primary" href="/submit">Check a skill</Link>
              <Link className="button" href="/catalog">Browse catalog</Link>
            </div>
          </div>
          <span className="cta-fin" aria-hidden><Fin size={260} /></span>
        </div>
      </section>

      <footer className="big-foot">
        <div className="wrap">
          <p className="big-logo" aria-hidden><Fin size={150} /> AKULA</p>
          <div className="big-cols">
            {FOOT.map((c) => (
              <nav key={c.t} aria-label={c.t}><h3>{c.t}</h3>{c.l.map(([n, h]) => <Link key={n} href={h!}>{n} <ChevronRight size={12} aria-hidden /></Link>)}</nav>
            ))}
            <p className="big-note">A report applies only to the exact version checked. No findings does not guarantee safety.</p>
          </div>
        </div>
      </footer>
    </>
  );
}
