import { db } from "@/db";
import { verdictByHash } from "@/db/repo";

/** A caller proves it holds the exact bundle by knowing its hash, so unlisted reports can be returned too. */
export async function GET(_: Request, ctx: { params: Promise<{ hash: string }> }) {
  const { hash } = await ctx.params;
  if (!/^[0-9a-f]{64}$/.test(hash)) return Response.json({ error: "Expected a sha256 bundle hash" }, { status: 400 });
  const found = verdictByHash(db(), hash);
  return Response.json(found ? { known: true, ...found } : { known: false });
}
