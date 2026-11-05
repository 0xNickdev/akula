import { z } from "zod";
import { db } from "@/db";
import { enqueue, recentByClient } from "@/db/repo";
import { clientId } from "@/lib/server";
import { IngestError, safeRelative } from "@/core/ingest/bundle";
import { parseGithubUrl } from "@/core/ingest/github";

const MAX_BODY = 4 * 1024 * 1024;
const PER_HOUR = 30;

const Body = z.union([
  z.object({ url: z.string().min(1).max(500), path: z.string().max(300).optional() }),
  z.object({ files: z.array(z.object({ path: z.string().min(1).max(300), content: z.string() })).min(1).max(100) }),
]);

export async function POST(req: Request) {
  const client = clientId(req);
  const d = db();
  if (recentByClient(d, client, 3600_000) >= PER_HOUR) {
    return Response.json({ error: "Too many checks this hour. Please try again later." }, { status: 429 });
  }
  // Reject by declared size first, so that an oversized body is never read into memory.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) {
    return Response.json({ error: "Request too large: the limit is 4 MB" }, { status: 413 });
  }
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Request too large: the limit is 4 MB" }, { status: 413 });

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(JSON.parse(raw));
  } catch {
    return Response.json({ error: "A GitHub link or skill files are required" }, { status: 400 });
  }
  try {
    if ("url" in body) {
      parseGithubUrl(body.url);
      return Response.json({ jobId: enqueue(d, "ingest", { kind: "github", url: body.url, path: body.path }, client) }, { status: 202 });
    }
    body.files.forEach((f) => safeRelative(f.path));
    return Response.json({ jobId: enqueue(d, "ingest", { kind: "upload", files: body.files }, client) }, { status: 202 });
  } catch (e) {
    if (e instanceof IngestError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
