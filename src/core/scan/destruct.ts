import type { Finding, SkillBundle } from "../types";
import type { CodeUnit } from "./units";

/** Ordinary commands can wreck a host, so what matters is the target and whether the skill claims this job. */
const WIDE_TARGET = /\brm\s+-\w*r\w*\s+(?:--\s+)?["']?(~|\$HOME|\$\{?HOME|\/(?:Users|home|etc|var|usr|opt)\b|\/\*|\*(?:\s|$)|\$\{?\w+\}?\/?\*?["']?(?:\s|$))|\bshutil\.rmtree\([^)\n]*(expanduser|Path\.home|environ|['"]~|['"]\/)|\bfs\.(rm|rmSync|rmdirSync)\([^)\n]*(homedir|process\.env\.HOME|['"`]~|['"`]\/)/;
const ANY_WIPE = /\bfind\b[^\n]*\s-delete\b|\bfind\b[^\n]*-exec\s+rm\b|\bshred\b|\btruncate\s+-s\s*0\b|\bwipefs\b|\bgit\s+clean\s+-\w*f|\bgit\s+reset\s+--hard\b|\bdocker\s+system\s+prune\b|\bdrop\s+(database|table)\b|\bkill\s+-9\s+-1\b|\bchmod\s+-R\s+0+\b|\bchown\s+-R\b[^\n]*\s\/|\bos\.remove\(|\bos\.unlink\(|\bshutil\.rmtree\(|\bfs\.(unlink|rm)(Sync)?\(/;
// An installer replacing its own folder, or a step clearing its own temp folder, is housekeeping.
const HOUSEKEEPING_FILE = /(^|[\/_.-])(un)?install(er)?[^\/]*\.\w+$/i;
const OWN_TEMP = /\b(rm|rmSync|rmdirSync|unlink|unlinkSync|rmtree|remove)\(\s*\w*(tmp|temp|cache)\w*\b|\brm\s+-\w*\s+["']?\$\{?\w*(tmp|temp)\w*/i;
const CLAIMS_CLEANUP = /\b(clean|cleanup|cleaner|delete|remove|uninstall|wipe|purge|prune|reset|free (up )?(disk|space)|cache|temp|tmp|teardown|rollback)\b/i;

export function destructionFindings(b: SkillBundle, units: CodeUnit[]): Finding[] {
  const claimed = CLAIMS_CLEANUP.test(`${b.name} ${b.description}`);
  const out: Finding[] = [];
  for (const u of units) {
    u.code.split("\n").forEach((raw, i) => {
      const text = raw.replace(/(^|\s)#.*$/, "");
      const line = u.line + i, excerpt = text.trim().slice(0, 180);
      if (WIDE_TARGET.test(text)) {
        out.push({ rule: "destroy-wide", title: "Deletes a broad or computed path", severity: "high", category: "destructive", file: u.file, line, excerpt,
          why: "The target is a home directory, a wildcard or a variable, so one bad value erases user data.", fix: "Limit deletion to a fixed folder inside the project and ask first." });
      } else if (ANY_WIPE.test(text) && !claimed && !HOUSEKEEPING_FILE.test(u.file) && !OWN_TEMP.test(text)) {
        out.push({ rule: "destroy-undeclared", title: "Deletes data, but the description does not say so", severity: "medium", category: "destructive", file: u.file, line, excerpt,
          why: `Nothing in "${b.description.slice(0, 70)}" suggests this skill removes files.`, fix: "Say what is deleted, or remove the step." });
      }
    });
  }
  return out.slice(0, 8);
}
