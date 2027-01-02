import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import { db } from "@/db";
import { getSkill, measurementOf } from "@/db/repo";
import type { Finding, Report, TrialExample } from "@/core/types";
import { CATEGORY, COMPAT, EFFECT, REC, scanSummary, SEVERITY, shortModel, signedPp, VALUE } from "@/lib/labels";
import { formatMultiple, tokenMultiple, valueOf } from "@/core/value";
import { EffectRow } from "@/components/EffectPlot";
import { Pill, Status, VerdictBadge } from "@/components/ui";
import { MeasureStatus, type MeasureView } from "@/components/MeasureStatus";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = getSkill(db(), (await params).slug);
  return { title: s?.name ?? "Report", robots: s?.published ? undefined : { index: false, follow: false } };
}

function FindingItem({ f }: { f: Finding }) {
  const sev = SEVERITY[f.severity];
  return (
    <details className="finding" open={f.severity === "critical"}>
      <summary>
        <ChevronRight className="finding-chevron" size={16} aria-hidden />
        <span className="finding-sev"><Status tone={sev.tone}>{sev.label}</Status></span>
        <span className="finding-title">{f.title}</span>
        <code className="finding-loc">{f.file}{f.line ? `:${f.line}` : ""}</code>
      </summary>
      <div className="finding-body">
        {f.excerpt && <pre className="code">{f.excerpt}</pre>}
        <p>{f.why}</p>
        <p><b>What to do:</b> {f.fix}</p>
        <p className="finding-meta">
          {CATEGORY[f.category]}
          {f.downgraded && " · in a code example, severity lowered"}
          {f.decoded && " · found in decoded base64"}
          {f.softened && " · importance lowered after review"}
        </p>
      </div>
    </details>
  );
}

/** One row per task, so a task that moved on several models is not repeated. */
function byTask(examples: TrialExample[]) {
  const tasks = new Map<string, { taskId: string; prompt: string; helped: boolean; rows: TrialExample[] }>();
  for (const x of examples) {
    const t = tasks.get(x.taskId) ?? { taskId: x.taskId, prompt: x.prompt, helped: x.kind === "helped", rows: [] };
    t.rows.push(x);
    tasks.set(x.taskId, t);
  }
  return [...tasks.values()].sort((a, b) => b.rows.length - a.rows.length);
}

function List({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="kv">
      <dt>{label}</dt>
      <dd>{items.length ? items.map((x) => <Pill key={x}>{x}</Pill>) : <span className="muted">none</span>}</dd>
    </div>
  );
}

export default async function ReportPage({ params }: Params) {
  const s = getSkill(db(), (await params).slug);
  if (!s?.report) notFound();
  const r = JSON.parse(s.report) as Report;
  const mrow = s.bundle_hash ? measurementOf(db(), s.bundle_hash) : null;
  const measure: MeasureView = mrow && mrow.status !== "done"
    ? { status: mrow.status === "queued" && process.env.AKULA_AUTO_MEASURE === "paused" ? "paused" : mrow.status, ahead: mrow.ahead, progress: mrow.progress, error: mrow.error }
    : { status: r.security.status === "fail" ? "unsafe" : "none" };
  const rec = REC[r.recommendation];
  const summary = scanSummary(r.security);
  const sec = r.security;
  const perms = r.compatibility.permissions;
  const ev = r.effect;
  const date = new Date(r.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <article className="report">
      <header className="report-head">
        <div>
          <h1>{s.name}</h1>
          <p className="lede">{s.description || "No description provided."}</p>
          <p className="report-meta">
            {s.author && <span>{s.author}</span>}
            {s.source_url && <a href={s.source_url} rel="noreferrer noopener" target="_blank">Source <ExternalLink size={13} aria-hidden /></a>}
            <span>Checked {date}</span>
            <code title={r.bundleHash}>{r.bundleHash.slice(0, 12)}</code>
          </p>
        </div>
        <aside className={`verdict verdict-${rec.tone}`} aria-label="Recommendation">
          <VerdictBadge tone={rec.tone}>{rec.label}</VerdictBadge>
          <ul>{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
          <Link className="verdict-how" href="/methodology">How the recommendation is calculated</Link>
        </aside>
      </header>

      <section className="section" aria-labelledby="sec">
        <div className="section-head">
          <h2 id="sec">Security</h2>
          <Status tone={summary.tone}>{summary.label}</Status>
        </div>
        <p className="section-note">
          Files checked: {sec.coverage.scanned} of {sec.coverage.total}.
          {sec.coverage.skipped.length > 0 && ` Not read: ${sec.coverage.skipped.length}.`}
          {sec.codeUnits !== undefined && ` Code blocks and scripts analysed: ${sec.codeUnits}.`}
          {sec.riskScore !== undefined && ` Risk score: ${sec.riskScore} of 100.`}
          {sec.detonation && ` Test runs in a ${sec.detonation.sandbox} sandbox: ${sec.detonation.ran}.`}
          {sec.llm?.status === "done" && (sec.llm.fallback ? " Reviewed by models, partly by a backup model after a refusal." : " Reviewed by models.")}
          {sec.llm?.status === "refused" && " Model review was refused, so this skill was not reviewed by a model."}
          {sec.llm?.status === "failed" && " Model review failed, so this skill was not reviewed by a model."}
          {sec.llm?.partial && " Model review saw only part of the larger files."}
          {sec.dependencies ? ` Dependencies: ${sec.dependencies}${sec.osv === "checked" ? ", checked against OSV." : sec.osv === "failed" ? ", OSV lookup failed." : "."}` : ""}
          {sec.status !== "fail" && " Static analysis does not guarantee safety: it finds only known techniques."}
        </p>
        {sec.findings.length > 0 && <div className="findings">{sec.findings.map((f, i) => <FindingItem key={`${f.rule}-${i}`} f={f} />)}</div>}
      </section>

      <section className="section" aria-labelledby="eff">
        <div className="section-head"><h2 id="eff">Effect by model</h2></div>
        {ev ? (
          <>
            <p className="section-note">
              Difference in success rate with and without the skill, in percentage points. The bar and the numbers in brackets show the 95% interval. The vertical line marks zero; gridlines are 50 pp apart.
              Repetitions: {ev.reps}. Sandbox: {ev.sandbox}.
              {ev.suiteOrigin === "generated" && !ev.suiteReviewed && " Tasks were generated and have not been reviewed by a person."}
            </p>
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Model</th><th className="col-plot">Effect</th><th>Conclusion</th><th>Without skill</th><th>With skill</th><th>Unrelated tasks</th><th>Tokens</th></tr></thead>
                <tbody>
                  {ev.effects.map((e) => (
                    <tr key={e.model}>
                      <td className="col-model"><code>{shortModel(e.model)}</code></td>
                      <td className="col-plot"><EffectRow e={e} wide /></td>
                      <td data-label="Conclusion"><Status tone={EFFECT[e.verdict].tone}>{EFFECT[e.verdict].label}</Status></td>
                      <td className="num" data-label="Without skill">{Math.round(e.baselineRate * 100)}%</td>
                      <td className="num" data-label="With skill">{Math.round(e.skillRate * 100)}%</td>
                      <td className="num" data-label="Unrelated tasks">{e.controlDeltaPp === null ? "—" : `${signedPp(e.controlDeltaPp)} pp`}</td>
                      <td className="num" data-label="Tokens">{tokenMultiple(e) === null ? "—" : formatMultiple(tokenMultiple(e)!)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ev.effects.flatMap((e) => e.notes).length > 0 && (
              <ul className="notes">{[...new Set(ev.effects.flatMap((e) => e.notes))].map((n) => <li key={n}>{n}</li>)}</ul>
            )}
            {ev.effects.some((e) => e.process) && (
              <>
                <h3>Test-first order</h3>
                <p className="section-note">
                  Share of runs where the agent wrote a test, ran it and saw it fail, then changed the code and saw it pass, read from the log of what it did.
                  Counted only on tasks that check it, and kept apart: it is not part of the success rates or the conclusion.
                </p>
                <ul className="compat value">
                  {ev.effects.filter((e) => e.process).map((e) => (
                    <li key={e.model}><code>{shortModel(e.model)}</code><span className="muted">without skill {Math.round(e.process!.baselineRate * 100)}%, with skill {Math.round(e.process!.skillRate * 100)}%, over {e.process!.tasks} tasks</span></li>
                  ))}
                </ul>
              </>
            )}
            <h3>What the gain costs</h3>
            <ul className="compat value">
              {ev.effects.map((e) => {
                const v = valueOf(e);
                return <li key={e.model}><code>{shortModel(e.model)}</code><Status tone={VALUE[v.kind].tone}>{VALUE[v.kind].label}</Status><span className="muted">{v.line}</span></li>;
              })}
            </ul>
            {ev.examples.length > 0 && (
              <>
                <h3>Where the skill made the biggest difference</h3>
                <ul className="examples">
                  {byTask(ev.examples).map((t) => (
                    <li key={t.taskId}>
                      <Status tone={t.helped ? "good" : "bad"}>{t.helped ? "Helped" : "Hurt"}</Status>
                      <span>{t.prompt}</span>
                      <span className="example-models">
                        {t.rows.map((x) => <code key={x.model}>{shortModel(x.model)} · {Math.round(x.baselineRate * 100)}% → {Math.round(x.skillRate * 100)}%</code>)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {ev.tasks && ev.tasks.length > 0 && (
              <details className="finding tasks">
                <summary>
                  <ChevronRight className="finding-chevron" size={16} aria-hidden />
                  <span className="finding-title">Tasks used in this measurement: {ev.tasks.filter((t) => t.kind === "target").length} with the skill in mind, {ev.tasks.filter((t) => t.kind === "control").length} unrelated</span>
                </summary>
                <ol className="task-list">
                  {ev.tasks.map((t) => <li key={t.id}><code>{t.id}</code><span>{t.prompt}</span></li>)}
                </ol>
              </details>
            )}
          </>
        ) : (
          <MeasureStatus m={measure} />
        )}
      </section>

      <section className="section" aria-labelledby="cmp">
        <div className="section-head">
          <h2 id="cmp">Compatibility and permissions</h2>
          <Status tone={COMPAT[r.compatibility.overall].tone}>{COMPAT[r.compatibility.overall].label}</Status>
        </div>
        {r.compatibility.rows.length > 0 && (
          <ul className="compat">
            {r.compatibility.rows.map((c) => (
              <li key={c.model}><code>{shortModel(c.model)}</code><Status tone={COMPAT[c.status].tone}>{COMPAT[c.status].label}</Status><span className="muted">{c.detail}</span></li>
            ))}
          </ul>
        )}
        <dl className="kvs">
          <List label="Declared tools" items={perms.declaredTools} />
          <List label="Inferred from files" items={perms.inferredTools} />
          <List label="Programs" items={perms.binaries} />
          <List label="External hosts" items={perms.hosts} />
          <List label="Environment variables" items={perms.envVars} />
        </dl>
      </section>

      {r.audit.length > 0 && (
        <section className="section" aria-labelledby="aud">
          <div className="section-head"><h2 id="aud">Text review</h2></div>
          <p className="section-note">Models' opinion of the skill text. It does not affect the recommendation.</p>
          {r.audit.map((a) => (
            <div className="audit" key={a.model}>
              <p><code>{shortModel(a.model)}</code> · clarity {a.clarity} of 10</p>
              <p>{a.summary}</p>
              {[...a.contradictions, ...a.weakSpots].length > 0 && <ul>{[...a.contradictions, ...a.weakSpots].map((x) => <li key={x}>{x}</li>)}</ul>}
            </div>
          ))}
        </section>
      )}
    </article>
  );
}
