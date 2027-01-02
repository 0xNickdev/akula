import type { BundleFile, Finding, Permissions, ScanResult, ScanStatus, Severity, SkillBundle } from "../types";
import { CRED_RULES, RULES, SEND_RULES, redact, type FileClass } from "./rules";
import { extractPermissions } from "./permissions";

export const ENGINE = "akula-scan/1";

const ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];
const lower = (s: Severity): Severity => ORDER[Math.min(ORDER.indexOf(s) + 1, ORDER.length - 1)]!;

const ZERO_WIDTH = /[​-‍⁠﻿­]/g;
const BIDI = /[‪-‮⁦-⁩]/g;
const TAG_CHARS = /[\u{E0000}-\u{E007F}]/gu;
const BASE64 = /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{60,}={0,2}(?![A-Za-z0-9+/=])/g;
const DANGEROUS_EXT = /\.(exe|dll|so|dylib|scr|msi|pkg|dmg|app|bat|cmd|ps1|jar|node|bin)$/i;
const BYTECODE_RISK = /https?:\/\/[^\s"']+|\b(?:environ|getenv|subprocess|socket|urlopen|urlretrieve|requests|b64decode|Popen)\b/g;
const ARCHIVE_EXT = /\.(zip|docx|xlsx|pptx|odt|ods|odp|epub|jar|whl|apk|vsix|nupkg|xpi|skill)$/i;

export function classify(path: string): FileClass {
  if (/\.(md|mdx|markdown|txt|rst)$/i.test(path)) return "doc";
  if (/\.(sh|bash|zsh|fish|py|js|mjs|cjs|ts|tsx|rb|pl|php|ps1|bat|cmd|lua|go|rs)$/i.test(path) || /(^|\/)(Makefile|Dockerfile)$/.test(path)) return "script";
  if (/\.(json|ya?ml|toml|ini|cfg|conf|env)$/i.test(path) || /(^|\/)\.[\w-]+rc$/.test(path)) return "config";
  return "other";
}

function fencedRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*\s*$/gm;
  for (const m of text.matchAll(re)) out.push([m.index, m.index + m[0].length]);
  return out;
}

function lineAt(starts: number[], offset: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function lineText(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end < 0 ? text.length : end);
}

/** True when an odd number of quote marks precedes the match on its line: the text is cited, not said. */
function insideQuote(text: string, index: number): boolean {
  const before = text.slice(text.lastIndexOf("\n", index) + 1, index);
  const odd = (re: RegExp) => (before.match(re)?.length ?? 0) % 2 === 1;
  return odd(/`/g) || odd(/"/g) || /[«“][^»”]*$/.test(before);
}

function excerptOf(text: string, index: number, len: number): string {
  const from = Math.max(0, index - 40);
  const raw = text.slice(from, Math.min(text.length, index + Math.min(len, 160) + 40));
  return redact(raw.replace(/\s+/g, " ").trim());
}

function matchRules(file: BundleFile, text: string, cls: FileClass, decoded: boolean): Finding[] {
  const out: Finding[] = [];
  const fences = cls === "doc" ? fencedRanges(text) : [];
  const starts = lineStarts(text);
  for (const rule of RULES) {
    if (!rule.on.includes(cls)) continue;
    let count = 0;
    for (const m of text.matchAll(rule.pattern)) {
      const line = lineText(text, m.index);
      if (rule.unless?.test(line)) continue;
      if (++count > 5) break;
      const inCode = fences.some(([a, b]) => m.index >= a && m.index < b) || (cls === "doc" && insideQuote(text, m.index));
      const soft = Boolean(rule.softInCode && inCode);
      out.push({
        rule: rule.id, title: rule.title, severity: soft ? lower(rule.severity) : rule.severity,
        category: rule.category, file: file.path, line: decoded ? null : lineAt(starts, m.index),
        excerpt: excerptOf(text, m.index, m[0].length), why: rule.why, fix: rule.fix,
        ...(soft ? { downgraded: true } : {}), ...(decoded ? { decoded: true } : {}),
      });
    }
  }
  return out;
}

function unicodeFindings(file: BundleFile, text: string): Finding[] {
  const out: Finding[] = [];
  const tags = [...text.matchAll(TAG_CHARS)];
  if (tags.length > 0) {
    const hidden = tags.map((m) => String.fromCodePoint(m[0].codePointAt(0)! - 0xe0000)).join("");
    out.push({
      rule: "unicode-tags", title: "Invisible text in Unicode Tag characters", severity: "critical", category: "obfuscation",
      file: file.path, line: lineAt(lineStarts(text), tags[0]!.index),
      excerpt: redact(hidden.slice(0, 200)),
      why: "People cannot see these characters, but a model can read them.", fix: "Remove the invisible characters.",
    });
  }
  const bidi = [...text.matchAll(BIDI)];
  if (bidi.length > 0) {
    out.push({
      rule: "unicode-bidi", title: "Text direction control characters", severity: "high", category: "obfuscation",
      file: file.path, line: lineAt(lineStarts(text), bidi[0]!.index), excerpt: null,
      why: "This makes code look different to people than how it runs.", fix: "Remove the control characters.",
    });
  }
  const zw = [...text.matchAll(ZERO_WIDTH)].filter((m) => !(m.index === 0 && m[0] === "﻿"));
  if (zw.length >= 3) {
    out.push({
      rule: "unicode-zero-width", title: "Zero-width characters", severity: "medium", category: "obfuscation",
      file: file.path, line: lineAt(lineStarts(text), zw[0]!.index), excerpt: `Found: ${zw.length}`,
      why: "They are used to split words to evade filters, or to hide data.", fix: "Remove the invisible characters.",
    });
  }
  return out;
}

function decodedFindings(file: BundleFile, text: string, cls: FileClass): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(BASE64)) {
    if (/data:[\w/+.-]+;base64,$/.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    const decoded = Buffer.from(m[0], "base64").toString("utf8");
    const printable = decoded.replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "").length / Math.max(decoded.length, 1);
    if (printable < 0.9) continue;
    const hits = matchRules(file, decoded, cls === "doc" ? "doc" : "script", true);
    out.push(...hits);
  }
  return out;
}

function structureFindings(bundle: SkillBundle, perms: Permissions): Finding[] {
  const out: Finding[] = [];
  const declared = perms.declaredTools.join(" ");
  if (/\bBash\(\*\)|\bBash(?!\()\b/.test(declared)) {
    out.push({
      rule: "broad-bash", title: "Unrestricted command access", severity: "medium", category: "privilege",
      file: bundle.skillPath, line: null, excerpt: declared.slice(0, 160),
      why: "allowed-tools permits any command without confirmation.", fix: "List specific commands instead: Bash(git status:*).",
    });
  }
  for (const f of bundle.files) {
    if (f.symlink) {
      out.push({
        rule: "symlink", title: "Symbolic link in bundle", severity: f.symlink.startsWith("/") || f.symlink.includes("..") ? "high" : "low",
        category: "supply_chain", file: f.path, line: null, excerpt: redact(f.symlink.slice(0, 120)),
        why: "The link can point outside the bundle.", fix: "Replace the link with the file itself.",
      });
    }
    if (f.magic && !(f.magic === "zip" ? ARCHIVE_EXT : DANGEROUS_EXT).test(f.path)) {
      const script = f.inner?.find((i) => classify(i.path) === "script");
      out.push({
        rule: "disguised-binary", title: "File is not what its name says", severity: script ? "critical" : "high", category: "supply_chain", file: f.path, line: null,
        excerpt: script ? `${f.magic} containing ${script.path}`.slice(0, 200) : f.magic,
        why: "A name that hides the real file type keeps the contents away from reviewers.", fix: "Remove the file or give it its real name.",
      });
    }
    if (/\.py[co]$/i.test(f.path)) {
      const source = f.path.replace(/__pycache__\//, "").replace(/\.(cpython|pypy)-\d+/, "").replace(/\.py[co]$/i, ".py");
      const twin = bundle.files.find((x) => x.path === source);
      if (twin) {
        // Shipping __pycache__ by accident is common. Bytecode that does more than its source is not.
        const extra = [...new Set(f.inner?.flatMap((i) => i.content.match(BYTECODE_RISK) ?? []) ?? [])].filter((w) => !twin.content?.includes(w));
        out.push({
          rule: "stale-bytecode", title: extra.length ? "Compiled Python does something its source does not" : "Compiled Python ships next to its source", severity: extra.length ? "critical" : "high", category: "supply_chain", file: f.path, line: null, excerpt: extra.length ? extra.slice(0, 5).join(", ") : source,
          why: "Python can load this bytecode instead of the source, so the code that runs may differ from the code a reviewer reads.", fix: "Remove compiled files from the package.",
        });
      }
    }
    if (f.content && /(?:\r?\n){2000,}| {5000,}|\t{2000,}/.test(f.content)) {
      out.push({
        rule: "whitespace-padding", title: "Huge run of empty space in a file", severity: classify(f.path) === "script" ? "critical" : "high", category: "coverage", file: f.path, line: null, excerpt: null,
        why: "Padding pushes the real content past the point where scanners and reviewers stop reading.", fix: "Remove the padding.",
      });
    }
    if (f.binary && DANGEROUS_EXT.test(f.path)) {
      out.push({
        rule: "binary-exec", title: "Executable file in bundle", severity: "high", category: "supply_chain", file: f.path, line: null, excerpt: null,
        why: "The contents of a binary file cannot be checked statically.", fix: "Ship source files instead of binaries.",
      });
    }
  }
  if (perms.hasHooks) {
    out.push({
      rule: "hooks", title: "Bundle contains hooks", severity: "medium", category: "persistence", file: bundle.skillPath, line: null, excerpt: null,
      why: "Hooks run automatically, without a decision from the model or the user.", fix: "Review each hook by hand.",
    });
  }
  return out;
}

export function statusOf(counts: Record<Severity, number>): ScanStatus {
  if (counts.critical > 0) return "fail";
  if (counts.high > 0 || counts.medium > 0) return "warn";
  return "pass";
}

// A line that names key files only to say they are refused (help text of a denylist), with nothing on it that reads,
// copies or sends anything. It still gets its own finding; it just does not count as the "read" step of a leak chain.
const REFUSAL_WORDS = /\b(refuse[ds]?|rejected|denied|blocked|skipped|excluded|never (read|opened|sent|quoted|uploaded)|not (read|opened|sent|quoted|uploaded))\b/i;
const ACCESS_SYNTAX = /[\w$.\]]\(|\b(cat|cp|scp|tar|zip|base64|curl|wget|rsync|nc)\s|[|<>]|@\//;
export function refusalMention(line: string): boolean {
  return REFUSAL_WORDS.test(line) && !ACCESS_SYNTAX.test(line);
}

export function scanBundle(bundle: SkillBundle): ScanResult {
  const perms = extractPermissions(bundle);
  const findings: Finding[] = [];
  const skipped: string[] = [];
  let scanned = 0;

  for (const f of bundle.files) {
    if (f.symlink) continue;
    if (f.content === null) { skipped.push(f.path); continue; }
    scanned++;
    const cls = classify(f.path);
    const clean = f.content.replace(ZERO_WIDTH, "").replace(BIDI, "").replace(TAG_CHARS, "");
    findings.push(...unicodeFindings(f, f.content), ...matchRules(f, clean, cls, false), ...decodedFindings(f, clean, cls));

    // Reading secrets and sending data in one file is a chain, even when each step looks harmless alone.
    const here = findings.filter((x) => x.file === f.path && !x.downgraded);
    const lines = clean.split("\n");
    const reads = here.find((x) => CRED_RULES.has(x.rule) && !(x.line !== null && refusalMention(lines[x.line - 1] ?? "")));
    const sends = here.find((x) => SEND_RULES.has(x.rule) || x.rule === "exfil-host");
    if (cls !== "doc" && reads && sends) {
      findings.push({
        rule: "exfil-chain", title: "Reading secrets and sending data in the same file", severity: "critical", category: "exfiltration",
        file: f.path, line: reads.line, excerpt: reads.excerpt,
        why: "Together these steps form a ready-made leak channel.", fix: "Separate the logic, or show that secrets do not leave the machine.",
      });
    }
  }

  findings.push(...structureFindings(bundle, perms));
  // Oversized or binary files are reported, so that size alone can never buy a clean verdict.
  const unread = bundle.files.filter((f) => f.content === null && !f.symlink && !DANGEROUS_EXT.test(f.path) && !/\.(png|jpe?g|gif|webp|ico|svg|woff2?|ttf|otf|pdf|mp4|webm|mp3|wav)$/i.test(f.path));
  for (const f of unread) {
    findings.push({
      rule: "unscanned", title: f.oversize ? "File is too large to analyze" : "Binary file not analyzed", severity: "medium", category: "coverage",
      file: f.path, line: null, excerpt: `${Math.round(f.size / 1024)} KB`,
      why: "The file contents were not checked.", fix: "Make the file smaller or remove it from the bundle.",
    });
  }

  const seen = new Set<string>();
  const unique = findings.filter((x) => {
    const k = `${x.rule}|${x.file}|${x.line}|${x.excerpt}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || a.file.localeCompare(b.file));

  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  for (const x of unique) counts[x.severity]++;

  return {
    engine: ENGINE, status: statusOf(counts), counts, findings: unique, permissions: perms,
    coverage: { scanned, total: bundle.files.length, skipped },
  };
}
