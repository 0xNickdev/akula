// One real tool-using run per model, in the real sandbox. Run before spending on a new model.
// npx tsx evals/smoke.mts provider:model [...]
import "../src/core/env";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgent } from "../src/core/eval/agent";
import { createClient } from "../src/core/eval/models";
import { createSandbox } from "../src/core/eval/sandbox";

const sandbox = createSandbox();
for (const id of process.argv.slice(2)) {
  const ws = await mkdtemp(join(tmpdir(), "akula-smoke-"));
  try {
    await writeFile(join(ws, "notes.txt"), "TODO a\nb\nTODO c\n");
    const started = Date.now();
    const r = await runAgent({
      client: createClient(id), workspace: ws, sandbox, system: "You are a coding agent. Work with the tools, then finish with a brief summary.",
      prompt: "Using a shell command, count the lines containing TODO in notes.txt and write just the number to count.txt.",
    });
    const out = await readFile(join(ws, "count.txt"), "utf8").catch(() => "(missing)");
    console.log(`${out.trim() === "2" ? "ok " : "BAD"} ${id} stop=${r.stop} steps=${r.steps} tokens=${r.tokens} ${Math.round((Date.now() - started) / 1000)}s count=${out.trim().slice(0, 20)}`);
  } catch (e) {
    console.log(`BAD ${id} ${(e as Error).message.slice(0, 200)}`);
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}
