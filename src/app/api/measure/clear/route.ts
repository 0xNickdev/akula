import { db } from "@/db";
import { clearMeasurementQueue } from "@/db/repo";
import { isAdmin } from "@/lib/server";

/** Empties the measurement queue. Results already published are kept. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  return Response.json({ removed: clearMeasurementQueue(db()) });
}
