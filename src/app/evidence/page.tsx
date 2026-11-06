import Link from "next/link";
import { db } from "@/db";
import { measuredSkills, type MeasuredSkill } from "@/db/repo";
import type { ModelEffect } from "@/core/types";
import { formatMultiple, tokenMultiple, valueOf } from "@/core/value";
import { EFFECT, shortModel, signedPp } from "@/lib/labels";
import { SCANNER } from "@/lib/measured";
import { Status } from "@/components/ui";

export const dynamic = "force-dynamic";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Cell({ e }: { e: ModelEffect | undefined }) {
  if (!e) return <td className="matrix-cell matrix-none"><span className="matrix-gap">not run</span></td>;
  const m = tokenMultiple(e);
  const measured = e.verdict !== "inconclusive";
  return (
    <td className="matrix-cell">
      <Status tone={EFFECT[e.verdict].tone}><span className="matrix-value">{measured ? signedPp(e.deltaPp) : "—"}</span></Status>
      <span className="matrix-sub">
        <span title={`Interval from ${signedPp(e.ciLowPp)} to ${signedPp(e.ciHighPp)} points`}>{measured ? `${signedPp(e.ciLowPp)}…${signedPp(e.ciHighPp)}` : "no data"}</span>
        <span>{m === null ? "—" : formatMultiple(m)}</span>
      </span>
    </td>
  );
}

function summarise(skills: MeasuredSkill[]) {
  const all = skills.flatMap((s) => s.effect.effects);
  const helpsSomewhere = skills.filter((s) => s.effect.effects.some((e) => e.verdict === "improves")).length;
  const harmsSomewhere = skills.filter((s) => s.effect.effects.some((e) => e.verdict === "harms")).length;
  const notNeeded = all.filter((e) => valueOf(e).kind === "not_needed").length;
  const multiples = all.map(tokenMultiple).filter((m): m is number => m !== null).sort((a, b) => a - b);
  const median = multiples.length ? multiples[Math.floor(multiples.length / 2)]! : null;
  const uneven = skills.filter((s) => {
    const v = s.effect.effects.filter((e) => e.verdict !== "inconclusive").map((e) => e.verdict === "improves");
    return v.includes(true) && v.includes(false);
  }).length;
  return { pairs: all.length, helpsSomewhere, harmsSomewhere, notNeeded, median, uneven };
}

export default function Evidence() {
  const skills = measuredSkills(db());
  const models = [...new Set(skills.flatMap((s) => s.effect.effects.map((e) => e.model)))];
  const sum = summarise(skills);

  return (
    <article className="evidence">
      <header className="evidence-head">
        <h1>Do skills actually help?</h1>
        <p className="lede">Each number comes from paired runs in a sandbox: the same task with the skill and without it, graded by deterministic checks and never by a model.</p>
      </header>

      {skills.length === 0 ? (
        <div className="empty"><h2>No measurements published yet</h2><p>Reports appear here once a skill has been measured.</p></div>
      ) : (
        <>
          <section className="section" aria-labelledby="matrix-title">
            <div className="section-head"><h2 id="matrix-title">Effect by skill and model</h2></div>
            <p className="section-note">
              Change in solved tasks, in percentage points. Below it, the 95% interval and how many times more tokens the skill used.
              {" "}{plural(skills.length, "skill")} on {plural(models.length, "model")}.
            </p>
            <div className="matrix-scroll" tabIndex={0} role="region" aria-labelledby="matrix-title">
              <table className="matrix">
                <thead>
                  <tr><th scope="col">Skill</th>{models.map((m) => <th key={m} scope="col" title={m}><code>{shortModel(m)}</code></th>)}</tr>
                </thead>
                <tbody>
                  {skills.map((s) => (
                    <tr key={s.slug}>
                      <th scope="row">
                        <Link href={`/s/${s.slug}`}>{s.name}</Link>
                        <span className="matrix-sub-row">
                          {s.effect.tasks ? `${s.effect.tasks.filter((t) => t.kind === "target").length} tasks, ` : ""}{s.effect.reps} repetitions
                          {!s.effect.suiteReviewed && s.effect.suiteOrigin === "generated" ? ", tasks not reviewed" : ""}
                        </span>
                      </th>
                      {models.map((m) => <Cell key={m} e={s.effect.effects.find((e) => e.model === m)} />)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="matrix-key">
              <div><dt><Status tone="good">Helps</Status></dt><dd>The whole interval is above zero.</dd></div>
              <div><dt><Status tone="warn">Not shown</Status></dt><dd>The interval touches zero. This is not proof of no effect.</dd></div>
              <div><dt><Status tone="bad">Harms</Status></dt><dd>The whole interval is below zero.</dd></div>
              <div><dt><Status tone="none">No data</Status></dt><dd>Too few tasks or too many failed runs.</dd></div>
            </dl>
          </section>

          <section className="section" aria-labelledby="reading-title">
            <div className="section-head"><h2 id="reading-title">What the measurements show</h2></div>
            <ul className="readout">
              <li><b>{sum.helpsSomewhere} of {skills.length}</b> measured skills have a proven gain on at least one model{sum.harmsSomewhere > 0 ? `, and ${sum.harmsSomewhere} made results worse on at least one.` : ". None made results worse."}</li>
              {sum.uneven > 0 && <li><b>{sum.uneven}</b> {sum.uneven === 1 ? "skill helps" : "skills help"} on some models and not on others, so a verdict for one model does not carry over to the next.</li>}
              <li><b>{sum.notNeeded} of {sum.pairs}</b> skill and model pairs did not need the skill: the model solved at least 95% of the tasks on its own.</li>
              {sum.median !== null && <li>The typical skill costs <b>{formatMultiple(sum.median)}</b> the tokens of working without it.</li>}
            </ul>
          </section>
        </>
      )}

      <section className="section" aria-labelledby="scanner-title">
        <div className="section-head"><h2 id="scanner-title">How well the scanner works</h2></div>
        <p className="section-note">
          Rules only, on {SCANNER.malicious} malicious and {SCANNER.benign} benign skills from <a href="https://github.com/lxyeternal/MalSkillBench" rel="noreferrer noopener" target="_blank">MalSkillBench</a> that were never used for tuning.
        </p>
        <table className="ledger">
          <tbody>
            <tr><th scope="row">Malicious skills flagged</th><td className="num">{SCANNER.flagged}</td></tr>
            <tr><th scope="row">Malicious skills marked as failing</th><td className="num">{SCANNER.failed}</td></tr>
            <tr><th scope="row">Benign skills wrongly marked as failing</th><td className="num">{SCANNER.falseFail}</td></tr>
            <tr><th scope="row">Benign skills with at least a warning</th><td className="num">{SCANNER.falseFlag}</td></tr>
          </tbody>
        </table>
        <p className="section-note">About a quarter of malicious skills got no warning. A clean scan does not mean a skill is safe.</p>
      </section>

      <section className="section" aria-labelledby="limits-title">
        <div className="section-head"><h2 id="limits-title">What this does not show</h2></div>
        <ul className="readout">
          <li>A small task set cannot stand in for real work. A gain here is a gain on these tasks.</li>
          <li>Tasks marked as not reviewed were written by a model and have not been checked by a person.</li>
          <li>Models change. A result applies to the listed model and the exact skill version it ran on.</li>
          <li>Token multiples are not prices: providers charge different rates.</li>
        </ul>
        <p className="section-note">Read <Link href="/methodology">how we measure</Link>, or take the <a href="/api/evidence">raw data as JSON</a>.</p>
      </section>
    </article>
  );
}
