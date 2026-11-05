import Link from "next/link";
import { Search } from "lucide-react";
import { db } from "@/db";
import { catalogCounts, listCatalog } from "@/db/repo";
import { REC } from "@/lib/labels";
import type { Recommendation } from "@/core/types";
import { SkillCard } from "@/components/SkillCard";

export const dynamic = "force-dynamic";

const FILTERS: Recommendation[] = ["use", "caution", "avoid", "unmeasured"];

function href(q: string, rec?: string) {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (rec) p.set("rec", rec);
  const s = p.toString();
  return s ? `/catalog?${s}` : "/catalog";
}

export default async function Catalog({ searchParams }: { searchParams: Promise<{ q?: string; rec?: string }> }) {
  const { q = "", rec } = await searchParams;
  const active = FILTERS.includes(rec as Recommendation) ? rec : undefined;
  const d = db();
  const rows = listCatalog(d, { q: q.slice(0, 100), rec: active });
  const counts = catalogCounts(d);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Skill catalog</h1>
          <p className="lede">What the scanner found and, where measured, how much a skill helps an agent across models.</p>
        </div>
        <form className="search" role="search" action="/catalog">
          <Search size={16} aria-hidden />
          <input className="search-input" name="q" type="search" defaultValue={q} placeholder="Name, author, task" aria-label="Search the catalog" />
          {active && <input type="hidden" name="rec" value={active} />}
        </form>
      </div>

      <nav className="filters" aria-label="Filter by recommendation">
        <Link className="chip" aria-current={!active ? "page" : undefined} href={href(q)}>All <b>{total}</b></Link>
        {FILTERS.map((f) => (
          <Link key={f} className="chip" aria-current={active === f ? "page" : undefined} href={href(q, f)}>
            {REC[f].label} <b>{counts[f] ?? 0}</b>
          </Link>
        ))}
      </nav>

      {rows.length > 0 ? (
        <div className="list">{rows.map((r) => <SkillCard key={r.id} row={r} />)}</div>
      ) : (
        <div className="empty">
          <h2>{total === 0 ? "The catalog is empty for now" : "Nothing found"}</h2>
          <p>{total === 0 ? "Check your first skill or fill the catalog with the npm run seed command." : "Change your search or reset the filter."}</p>
          {total === 0 ? <Link className="button button-primary" href="/submit">Check a skill</Link> : <Link className="button" href="/catalog">Reset</Link>}
        </div>
      )}
    </>
  );
}
