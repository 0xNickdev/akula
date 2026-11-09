import { db } from "@/db";
import { releaseRunningMeasurements } from "@/db/repo";
import { isAdmin } from "@/lib/server";

/** Called by the eval host on start, so a measurement cut off by a restart is not left hanging. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  return Response.json({ released: releaseRunningMeasurements(db()) });
}
