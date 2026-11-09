import { db } from "@/db";
import { claimMeasurement } from "@/db/repo";
import { isAdmin } from "@/lib/server";

/** The eval host takes the oldest queued measurement. 204 means the queue is empty. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  const m = claimMeasurement(db());
  if (!m) return new Response(null, { status: 204 });
  return Response.json({ id: m.id, bundleHash: m.bundle_hash, attempt: m.attempts, bundle: m.bundle });
}
