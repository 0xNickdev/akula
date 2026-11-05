import { z } from "zod";
import { db } from "@/db";
import { enqueue, getSkill } from "@/db/repo";
import { isAdmin } from "@/lib/server";

const Body = z.object({ reps: z.number().int().min(2).max(10).default(3) });

/** Each run spends real money, so this route never opens to anonymous visitors. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  const s = getSkill(db(), (await ctx.params).slug);
  if (!s?.latest_version_id) return Response.json({ error: "Skill not found" }, { status: 404 });
  const { reps } = Body.parse(await req.json().catch(() => ({})));
  return Response.json({ jobId: enqueue(db(), "eval", { versionId: s.latest_version_id, skillId: s.id, reps }) }, { status: 202 });
}
