import { db } from "@/db";
import { finishMeasurement, importEval, publishMeasured, usableEval } from "@/db/repo";
import { EvalImportSchema } from "@/core/eval/result";
import { isAdmin } from "@/lib/server";

/** Evals run on a separate host with Docker. A result is accepted only for the exact bundle it measured. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  const parsed = EvalImportSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid eval result" }, { status: 400 });
  const updated = importEval(db(), parsed.data.bundleHash, parsed.data.result);
  if (updated === 0) return Response.json({ error: "No version with this bundle hash" }, { status: 404 });
  if (parsed.data.result.complete && finishMeasurement(db(), parsed.data.bundleHash) && usableEval(parsed.data.result)) publishMeasured(db(), parsed.data.bundleHash);
  return Response.json({ updated });
}
