import { z } from "zod";
import { db } from "@/db";
import { updateMeasurement } from "@/db/repo";
import { isAdmin } from "@/lib/server";

const Body = z.union([z.object({ progress: z.string().max(120) }), z.object({ error: z.string().max(300) })]);

/** Progress keeps the lease alive; an error ends the measurement. Results arrive through /api/evals. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid body" }, { status: 400 });
  const { id } = await ctx.params;
  const ok = updateMeasurement(db(), id, parsed.data);
  return ok ? Response.json({ ok }) : Response.json({ error: "No running measurement with this id" }, { status: 404 });
}
