import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Report } from "@/core/types";
import type { CatalogRow } from "@/db/repo";
import { COMPAT, REC, scanSummary } from "@/lib/labels";
import { formatMultiple, tokenMultiple } from "@/core/value";
import { EffectRow, NotMeasured } from "./EffectPlot";
import { Pill, Status, VerdictBadge } from "./ui";

export function SkillCard({ row }: { row: CatalogRow }) {
  const report = row.report ? (JSON.parse(row.report) as Report) : null;
  const scan = report?.security;
  const measured = report?.effect?.effects ?? [];
  const effects = measured.slice(0, 3);
  const multiples = measured.map(tokenMultiple).filter((m): m is number => m !== null);
  const cost = multiples.length ? [Math.min(...multiples), Math.max(...multiples)] as const : null;
  const rec = report ? REC[report.recommendation] : null;
  const compat = report && effects.length > 0 ? COMPAT[report.compatibility.overall] : null;
  const perms = report?.compatibility.permissions;
  const tools = [...new Set([...(perms?.declaredTools ?? []), ...(perms?.inferredTools ?? [])].map((t) => t.split("(")[0]!))].slice(0, 3);
  const summary = scan ? scanSummary(scan) : null;

  return (
    <article className="card">
      <div className="card-id">
        <h2 className="card-name"><Link href={`/s/${row.slug}`}>{row.name}</Link></h2>
        <p className="card-author">{row.author ?? "author not specified"}</p>
        <p className="card-desc">{row.description || "No description provided."}</p>
      </div>
      <dl className="card-metrics">
        <div className="metric">
          <dt>Security</dt>
          <dd>
            {summary && <Status tone={summary.tone}>{summary.label}</Status>}
            {scan && <span className="metric-sub">Files: {scan.coverage.scanned} of {scan.coverage.total}</span>}
          </dd>
        </div>
        <div className="metric metric-effect">
          <dt>Effect, pp</dt>
          <dd>
            {effects.length ? effects.map((e) => <EffectRow key={e.model} e={e} />) : <NotMeasured />}
            {cost && (
              <span className="metric-sub">
                Tokens <span className="metric-data">{cost[0] === cost[1] ? formatMultiple(cost[0]) : `${formatMultiple(cost[0])}–${formatMultiple(cost[1])}`}</span>
                {measured.length > effects.length && ` · ${measured.length - effects.length} more in the report`}
              </span>
            )}
          </dd>
        </div>
        <div className="metric">
          <dt>Requires</dt>
          <dd className="tools">{tools.length ? tools.map((t) => <Pill key={t}>{t}</Pill>) : <span className="metric-sub">No special permissions</span>}</dd>
        </div>
      </dl>
      <div className="card-verdict">
        {rec && <VerdictBadge tone={rec.tone}>{rec.label}</VerdictBadge>}
        {compat && <span className="metric-sub">Compatibility: <span className={`text-${compat.tone}`}>{compat.label.toLowerCase()}</span></span>}
        <Link className="card-open" href={`/s/${row.slug}`} aria-label={`Report: ${row.name}`}>
          Report <ArrowRight size={15} aria-hidden />
        </Link>
      </div>
    </article>
  );
}
