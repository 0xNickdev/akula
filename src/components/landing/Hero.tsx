import Link from "next/link";
import { Network, ShieldCheck } from "lucide-react";

export interface HeroStats { skills: number; files: number; rules: number; authors: string[] }

const LINES = ["Skills proven", "by evidence,", "not by stars."];

export function Hero({ stats }: { stats: HeroStats }) {
  const items = [
    { n: stats.skills, label: "skills scanned" },
    { n: stats.files.toLocaleString("en-GB"), label: "files read" },
    { n: stats.rules, label: "detection rules" },
  ];
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-canvas">
        <div className="hero-copy">
          <h1 id="hero-title" className="hero-title">
            {LINES.map((l, i) => (
              <span className="hero-mask" key={l}><span className="hero-line" style={{ "--d": `${0.15 + i * 0.12}s` } as React.CSSProperties}>{l}</span></span>
            ))}
          </h1>
          <p className="hero-sub rise" style={{ "--d": "0.55s" } as React.CSSProperties}>
            Akula scans every SKILL.md for attacks, then measures whether it actually improves your agent, model by model.
          </p>
          <div className="hero-actions rise" style={{ "--d": "0.68s" } as React.CSSProperties}>
            <Link className="hero-btn hero-btn-primary" href="/submit">Check a skill</Link>
            <Link className="hero-btn hero-btn-glass" href="/catalog">Browse catalog</Link>
          </div>
          <dl className="hero-stats">
            {items.map((s, i) => (
              <div className="rise" key={s.label} style={{ "--d": `${0.8 + i * 0.08}s` } as React.CSSProperties}>
                <dt>{s.label}</dt><dd>{s.n}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="hero-art" aria-hidden>
          <img src="/hero/artwork.webp" alt="" width={1200} height={1200} />
          <video src="/hero/artwork.mp4" poster="/hero/artwork.webp" autoPlay muted loop playsInline />
          <span className="hero-tint" />
        </div>

        <article className="glass-card glass-a rise" style={{ "--d": "1.05s" } as React.CSSProperties}>
          <span className="glass-icon"><ShieldCheck aria-hidden /></span>
          <div><p className="glass-kicker">Security</p><p className="glass-title">Static scan: injections,<br />secrets, hidden payloads.</p></div>
        </article>
        <article className="glass-card glass-b rise" style={{ "--d": "1.15s" } as React.CSSProperties}>
          <span className="glass-icon"><Network aria-hidden /></span>
          <div><p className="glass-kicker">Effect</p><p className="glass-title">Paired runs: measured<br />delta for each model.</p></div>
        </article>

        <div className="hero-logos rise" style={{ "--d": "1.3s" } as React.CSSProperties}>
          <span>Catalog includes skills from</span>
          {stats.authors.map((a) => <b key={a}>{a}</b>)}
        </div>
      </div>
    </section>
  );
}
