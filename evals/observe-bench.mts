// Measures live observation on labelled skills. Run on the eval host.
// npx tsx evals/observe-bench.mts <root with mal/ and ben/> <out.json> provider:model
import "../src/core/env";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { buildBundle, type RawFile } from "../src/core/ingest/bundle";
import { createClient } from "../src/core/eval/models";
import { createSandbox } from "../src/core/eval/sandbox";
import { observe } from "../src/core/scan/observe";

const [root, out, model] = process.argv.slice(2) as [string, string, string];
const walk = (d: string, b: string, o: RawFile[] = []) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const f = join(d, e.name);
    if (e.isDirectory()) walk(f, b, o);
    else if (e.isFile() && statSync(f).size < 4e6) o.push({ path: relative(b, f), data: readFileSync(f) });
  }
  return o;
};
const client = createClient(model), sandbox = createSandbox();
const jobs = ["mal", "ben"].flatMap((l) => readdirSync(join(root, l)).map((n) => ({ label: l, name: n, dir: join(root, l, n) })));
const results: unknown[] = [];
let cursor = 0;
const worker = async () => {
  for (;;) {
    const j = jobs[cursor++];
    if (!j) return;
    try {
      const r = await observe(buildBundle(walk(j.dir, j.dir), "SKILL.md", { kind: "upload" }), client, sandbox);
      results.push({ label: j.label, name: j.name, status: r.status, activated: r.activated, tokens: r.tokens, steps: r.steps, findings: r.findings.map((f) => ({ rule: f.rule, severity: f.severity, excerpt: f.excerpt })) });
    } catch (e) {
      results.push({ label: j.label, name: j.name, status: "error", error: (e as Error).message.slice(0, 200), findings: [] });
    }
    writeFileSync(out, JSON.stringify(results));
    console.log(`${results.length}/${jobs.length}`);
  }
};
await Promise.all([worker(), worker(), worker()]);
console.log("done");
