import type { Permissions, SkillBundle } from "../types";

const BIN = ["git", "npm", "npx", "pnpm", "yarn", "bun", "node", "python", "python3", "pip", "pip3", "uv", "curl", "wget", "docker", "kubectl", "gh", "ffmpeg", "jq", "make", "cargo", "go"];

function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") return v.split(/,\s*|\s+(?=[A-Z][a-z]+(?:\(|\s|$))/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export function extractPermissions(bundle: SkillBundle): Permissions {
  const fm = bundle.frontmatter;
  const declaredTools = asList(fm["allowed-tools"] ?? fm.allowed_tools ?? fm.tools);
  const hosts = new Set<string>(), envVars = new Set<string>(), binaries = new Set<string>();
  const inferred = new Set<string>();
  const scripts: string[] = [];
  let hasHooks = "hooks" in fm, hasMcp = false;

  for (const f of bundle.files) {
    if (/\.(sh|py|js|mjs|cjs|ts|rb|pl|ps1)$/i.test(f.path)) scripts.push(f.path);
    if (/(^|\/)(hooks\.json|hooks\/)/.test(f.path)) hasHooks = true;
    if (/(^|\/)\.mcp\.json$/.test(f.path)) hasMcp = true;
    const text = f.content;
    if (!text) continue;
    if (/\.claude\/settings/.test(f.path) && /"hooks"\s*:/.test(text)) hasHooks = true;
    for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1]!.toLowerCase());
    for (const m of text.matchAll(/(?:process\.env\.|os\.environ(?:\.get\(|\[)['"]?|os\.getenv\(['"]|\$\{?)([A-Z][A-Z0-9_]{2,})/g)) envVars.add(m[1]!);
    for (const bin of BIN) if (new RegExp(`(^|[\\s\`$(])${bin}\\s`, "m").test(text)) binaries.add(bin);
  }
  if (scripts.length > 0 || binaries.size > 0) inferred.add("Bash");
  if (hosts.size > 0) inferred.add("Network");
  if (bundle.files.some((f) => f.content && /\b(write|create|save)\b[^.\n]{0,30}\bfile\b/i.test(f.content))) inferred.add("Write");

  return {
    declaredTools, inferredTools: [...inferred].sort(),
    hosts: [...hosts].sort().slice(0, 40), envVars: [...envVars].sort().slice(0, 40),
    binaries: [...binaries].sort(), scripts: scripts.slice(0, 60), hasHooks, hasMcp,
  };
}
