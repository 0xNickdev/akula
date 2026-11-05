import { db } from "@/db";
import { getSkill } from "@/db/repo";

export async function GET(_: Request, ctx: { params: Promise<{ slug: string }> }) {
  const s = getSkill(db(), (await ctx.params).slug);
  if (!s) return Response.json({ error: "Skill not found" }, { status: 404 });
  return Response.json({ slug: s.slug, name: s.name, bundleHash: s.bundle_hash, report: s.report ? JSON.parse(s.report) : null });
}
