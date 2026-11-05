import type { Finding, SkillBundle } from "../types";
import type { CodeUnit } from "./units";

export interface Dep { ecosystem: "npm" | "PyPI"; name: string; version: string | null; file: string; line: number | null }

// Frequently impersonated packages. A close but different name is the classic typosquat.
const POPULAR: Record<Dep["ecosystem"], string[]> = {
  npm: ["react", "react-dom", "lodash", "express", "axios", "chalk", "commander", "next", "vue", "webpack", "typescript", "eslint", "prettier", "moment", "dotenv", "request", "jest", "vite", "tailwindcss", "zod", "openai", "uuid", "yargs", "debug", "colors"],
  PyPI: ["requests", "numpy", "pandas", "flask", "django", "fastapi", "urllib3", "pillow", "scipy", "boto3", "pyyaml", "cryptography", "beautifulsoup4", "selenium", "openai", "anthropic", "matplotlib", "pytest", "sqlalchemy", "setuptools", "python-dotenv", "httpx", "tensorflow", "torch"],
};
const LOOKS_LIKE: [RegExp, string][] = [[/z$/, "s"], [/0/g, "o"], [/1/g, "l"], [/rn/g, "m"]];

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
  }
  return d[a.length]![b.length]!;
}

export function typosquatOf(dep: Pick<Dep, "ecosystem" | "name">): string | null {
  const n = dep.name.toLowerCase().replace(/_/g, "-");
  const known = POPULAR[dep.ecosystem];
  if (known.includes(n)) return null;
  for (const p of known) {
    if (p.length >= 4 && n.length >= 4 && distance(n, p) === 1) return p;
    for (const [re, to] of LOOKS_LIKE) if (n.replace(re, to) === p) return p;
    if (n === `${p}-js` || n === `${p}js` || n === `py${p}` || n === `${p}-py` || n === `${p}2`) continue;
  }
  return null;
}

function fromManifests(b: SkillBundle, out: Dep[], findings: Finding[]) {
  for (const f of b.files) {
    if (!f.content) continue;
    if (/(^|\/)package\.json$/.test(f.path)) {
      let pkg: Record<string, Record<string, string>>;
      try { pkg = JSON.parse(f.content); } catch { continue; }
      for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
        for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
          if (/^(git|https?|file|github:)|\.git\b|^[\w-]+\/[\w.-]+$/.test(String(spec))) {
            findings.push({ rule: "dep-external", title: "Dependency from an unpinned external source", severity: "high", category: "supply_chain", file: f.path, line: null, excerpt: `${name}: ${spec}`.slice(0, 160), why: "The code comes from outside the registry and can change after review.", fix: "Use a published version pinned in a lockfile." });
          } else out.push({ ecosystem: "npm", name, version: String(spec).replace(/^[\^~>=<\s]+/, "") || null, file: f.path, line: null });
        }
      }
      for (const hook of ["preinstall", "install", "postinstall", "prepare"]) {
        const cmd = pkg.scripts?.[hook];
        if (cmd && hook !== "prepare") {
          findings.push({ rule: "install-hook", title: `Code runs on install (${hook})`, severity: /curl|wget|node -e|base64|http/.test(cmd) ? "critical" : "high", category: "supply_chain", file: f.path, line: null, excerpt: cmd.slice(0, 160), why: "Install hooks execute before anyone reviews the package.", fix: "Remove the hook or make it an explicit step." });
        }
      }
    }
    if (/(^|\/)requirements[^/]*\.txt$/.test(f.path)) {
      f.content.split("\n").forEach((raw, i) => {
        const l = raw.trim();
        if (!l || l.startsWith("#")) return;
        if (/^(git\+|https?:|--index-url|--extra-index-url|-i\s)/.test(l)) {
          findings.push({ rule: "dep-external", title: "Dependency from an unpinned external source", severity: "high", category: "supply_chain", file: f.path, line: i + 1, excerpt: l.slice(0, 160), why: "The package comes from outside PyPI and can change after review.", fix: "Use a published, pinned version." });
          return;
        }
        const m = /^([A-Za-z0-9._-]+)\s*(?:==\s*([\w.]+))?/.exec(l);
        if (m) out.push({ ecosystem: "PyPI", name: m[1]!, version: m[2] ?? null, file: f.path, line: i + 1 });
      });
    }
    if (/(^|\/)setup\.py$/.test(f.path) && /cmdclass\s*=/.test(f.content)) {
      findings.push({ rule: "install-hook", title: "Code runs on install (setup.py)", severity: "high", category: "supply_chain", file: f.path, line: null, excerpt: null, why: "A custom install command executes during installation.", fix: "Remove the custom command." });
    }
  }
}

function fromCommands(units: CodeUnit[], out: Dep[], findings: Finding[]) {
  for (const u of units) {
    if (u.lang !== "shell") continue;
    u.code.split("\n").forEach((l, i) => {
      const m = /\b(npm\s+(?:i|install|add)|pnpm\s+add|yarn\s+add|pip3?\s+install|uv\s+pip\s+install)\s+(.+)/.exec(l);
      if (!m) return;
      const eco: Dep["ecosystem"] = /pip/.test(m[1]!) ? "PyPI" : "npm";
      for (const tok of m[2]!.split(/\s+/)) {
        if (!tok || tok.startsWith("-") || /[$<>|&;]/.test(tok) || tok === ".") continue;
        if (/^(git\+|https?:)/.test(tok)) {
          findings.push({ rule: "dep-external", title: "Installs a package from a URL", severity: "high", category: "supply_chain", file: u.file, line: u.line + i, excerpt: l.trim().slice(0, 160), why: "The code is not pinned to a registry release.", fix: "Install a pinned registry version." });
          continue;
        }
        const [name, version] = eco === "npm" ? tok.replace(/^(@[^/]+\/[^@]+|[^@]+)@?/, "$1\0").split("\0") : tok.split("==");
        if (name && /^[@\w./-]+$/.test(name)) out.push({ ecosystem: eco, name, version: version || null, file: u.file, line: u.line + i });
      }
    });
  }
}

export function collectDeps(b: SkillBundle, units: CodeUnit[]): { deps: Dep[]; findings: Finding[] } {
  const deps: Dep[] = [], findings: Finding[] = [];
  fromManifests(b, deps, findings);
  fromCommands(units, deps, findings);
  for (const d of deps) {
    const real = typosquatOf(d);
    if (real) {
      findings.push({ rule: "typosquat", title: `Name resembles the popular package ${real}`, severity: "high", category: "supply_chain", file: d.file, line: d.line, excerpt: `${d.ecosystem}: ${d.name}`, why: "Attackers publish look-alike names to catch typos.", fix: `Check whether ${real} was intended.` });
    }
  }
  return { deps, findings };
}

/** Looks up known advisories, including OSV's MAL- entries for confirmed malicious packages. */
export async function queryOsv(deps: Dep[], fetcher: typeof fetch = fetch): Promise<Finding[]> {
  const unique = [...new Map(deps.map((d) => [`${d.ecosystem}:${d.name}:${d.version ?? ""}`, d])).values()].slice(0, 200);
  if (unique.length === 0) return [];
  const res = await fetcher("https://api.osv.dev/v1/querybatch", {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ queries: unique.map((d) => ({ package: { name: d.name, ecosystem: d.ecosystem }, ...(d.version && /^\d/.test(d.version) ? { version: d.version } : {}) })) }),
  });
  if (!res.ok) throw new Error(`OSV responded ${res.status}`);
  const data = (await res.json()) as { results?: { vulns?: { id: string }[] }[] };
  const out: Finding[] = [];
  (data.results ?? []).forEach((r, i) => {
    const d = unique[i]!;
    const ids = (r.vulns ?? []).map((v) => v.id);
    const mal = ids.filter((id) => id.startsWith("MAL-"));
    if (mal.length) out.push({ rule: "dep-malicious", title: `Known malicious package: ${d.name}`, severity: "critical", category: "supply_chain", file: d.file, line: d.line, excerpt: mal.slice(0, 3).join(", "), why: "OSV lists this package as malware.", fix: "Remove it and treat any machine that installed it as compromised." });
    else if (ids.length && d.version) out.push({ rule: "dep-vulnerable", title: `Known vulnerabilities in ${d.name}`, severity: "medium", category: "supply_chain", file: d.file, line: d.line, excerpt: ids.slice(0, 3).join(", "), why: "This version has published advisories.", fix: "Upgrade to a fixed version." });
  });
  return out;
}
