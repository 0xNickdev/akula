import "@/core/env";
import { db } from "@/db";
import { claimJob, failJob, finishJob } from "@/db/repo";
import { HANDLERS } from "./jobs";

let stopping = false;
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { stopping = true; });

async function main() {
  const d = db();
  console.log("[akula] worker started");
  while (!stopping) {
    const job = claimJob(d);
    if (!job) { await new Promise((r) => setTimeout(r, 700)); continue; }
    try {
      const handler = HANDLERS[job.type];
      if (!handler) throw new Error(`Unknown job type ${job.type}`);
      finishJob(d, job.id, await handler(d, job));
      console.log(`[akula] ${job.type} ${job.id} done`);
    } catch (e) {
      failJob(d, job.id, (e as Error).message);
      console.error(`[akula] ${job.type} ${job.id} error:`, (e as Error).message);
    }
  }
}

void main();
