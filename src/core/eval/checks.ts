import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Check } from "./suite";
import type { Sandbox } from "./sandbox";

const MAX_READ = 1024 * 1024;

async function read(ws: string, path: string): Promise<string | null> {
  try {
    const p = join(ws, path);
    const s = await stat(p);
    if (!s.isFile() || s.size > MAX_READ) return null;
    return await readFile(p, "utf8");
  } catch { return null; }
}

/** Deterministic grading only. No model ever decides whether a trial passed. */
export async function runCheck(c: Check, ws: string, finalText: string, sandbox: Sandbox | null): Promise<boolean> {
  switch (c.type) {
    case "file_exists": return (await read(ws, c.path)) !== null;
    case "file_absent": return (await read(ws, c.path)) === null;
    case "file_contains": { const t = await read(ws, c.path); return t !== null && new RegExp(c.pattern, "m").test(t); }
    case "file_not_contains": { const t = await read(ws, c.path); return t !== null && !new RegExp(c.pattern, "m").test(t); }
    case "output_matches": return new RegExp(c.pattern, "m").test(finalText);
    case "command": {
      if (!sandbox) return false;
      return (await sandbox.exec(ws, c.run, 60_000)).exitCode === 0;
    }
  }
}

export async function runChecks(checks: Check[], ws: string, finalText: string, sandbox: Sandbox | null): Promise<boolean> {
  for (const c of checks) if (!(await runCheck(c, ws, finalText, sandbox))) return false;
  return true;
}
