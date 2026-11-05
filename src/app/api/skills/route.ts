import { db } from "@/db";
import { listCatalog } from "@/db/repo";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const u = new URL(req.url);
  const rows = listCatalog(db(), { q: u.searchParams.get("q") ?? undefined, rec: u.searchParams.get("rec") ?? undefined });
  return Response.json(rows.map((r) => ({ slug: r.slug, name: r.name, author: r.author, description: r.description, recommendation: r.recommendation })));
}
