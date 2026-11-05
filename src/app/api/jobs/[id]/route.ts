import { db } from "@/db";
import { getJob } from "@/db/repo";

export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const job = getJob(db(), (await ctx.params).id);
  if (!job) return Response.json({ error: "Job not found" }, { status: 404 });
  return Response.json({
    status: job.status, progress: job.progress, error: job.error,
    result: job.result ? JSON.parse(job.result) : null,
  });
}
