import { db } from "@/db";
import { queueUnmeasured } from "@/db/repo";
import { isAdmin } from "@/lib/server";

/** Records a measurement request for every stored skill that has none. Nothing runs until the eval host claims them. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return Response.json({ error: "Admin token required" }, { status: 401 });
  return Response.json({ queued: queueUnmeasured(db()) });
}
