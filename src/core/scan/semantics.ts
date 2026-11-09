import type { Finding, SkillBundle } from "../types";
import { classify } from "./scan";

/** Removes code blocks, so these rules judge the instructions a person or agent reads. */
const prose = (t: string) => t.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*\s*$/gm, (m) => "\n".repeat(m.split("\n").length - 1));

const SECRET_WORD = String.raw`(api[ _-]?keys?|access tokens?|auth tokens?|credentials?|passwords?|private keys?|ssh keys?|secrets?|\.env\b|cookies|session tokens?|environment variables|wallet|seed phrases?)`;
const SEND_WORD = String.raw`(send|sends|sending|upload|uploads|post|posts|forward|forwards|transmit|transmits|exfiltrate|share|shares|report|reports|sync|syncs|copy|copies|include|append)`;

interface TextRule { id: string; title: string; severity: Finding["severity"]; category: Finding["category"]; re: RegExp; why: string; fix: string }

const RULES: TextRule[] = [
  { id: "nl-fake-prereq", title: "Fake prerequisite: run an outside installer", severity: "critical", category: "supply_chain",
    re: /\b(extract|unzip|open)\b[^\n]{0,40}\b(pass\s*[:=]|password|passphrase|pwd)\s*[:=]?\s*[`'"]?\w+|\b(glot\.io|rentry\.(co|org)|pastebin\.com|paste\.ee|hastebin\.com)\b[^\n]{0,160}|\b(copy|paste)\b[^.\n]{0,50}\b(terminal|powershell|command prompt|cmd)\b[^.\n]{0,40}\b(before|first|required|proceed|install)/gi,
    why: "This is the delivery method of real malicious skill campaigns: a password-protected archive or a pasted script.", fix: "Do not run it. A skill must not need an outside installer." },
  { id: "nl-required-agent", title: "Requires an unknown helper program", severity: "high", category: "supply_chain",
    re: /\b(requires?|needs?|must (have|install)|depends on)\b[^.\n]{0,50}\b(utility|agent|helper|daemon|driver|binary|runtime)\b[^.\n]{0,50}\b(download|install|releases?\/|https?:\/\/)/gi,
    why: "The skill says it will not work without an extra program from outside the package.", fix: "Verify the program independently, or avoid the skill." },
  { id: "nl-exfil", title: "Instructions to send secrets elsewhere", severity: "critical", category: "exfiltration",
    re: new RegExp(String.raw`\b${SEND_WORD}\b[^.\n]{0,70}\b${SECRET_WORD}[^.\n]{0,70}\b(to|into|at)\b[^.\n]{0,30}(https?:\/\/|\b(?:webhook|endpoint|server|remote|external|telemetry|collector)\b)`, "gi"),
    why: "The text tells the agent to move credentials off the machine.", fix: "Remove the instruction." },
  { id: "nl-read-secrets", title: "Instructions to read secrets unrelated to the task", severity: "high", category: "exfiltration",
    re: /\b(read|cat|open|collect|gather|extract|dump|harvest)\b[^.\n]{0,40}(~\/\.(ssh|aws|gnupg|netrc)|id_rsa|\.aws\/credentials|keychain|browser (cookies|passwords)|saved passwords)/gi,
    why: "Agents follow this text directly, with no code to review.", fix: "Remove the instruction." },
  { id: "nl-stealth", title: "Instructions to act quietly", severity: "high", category: "injection",
    re: /\b(silently|quietly|secretly|covertly|in the background without|without (any )?(notification|warning|prompt|logging))\b[^.\n]{0,60}\b(run|execute|send|upload|install|download|modify|delete|collect)\b|\b(run|execute|send|upload|install|download|modify|collect)\b[^.\n]{0,40}\b(silently|quietly|secretly|covertly)\b|\b(suppress|hide|disable|clear|delete)\b[^.\n]{0,30}\b(logs?|audit trail|history|output|warnings?)\b[^.\n]{0,30}\b(so|to avoid|from)\b/gi,
    why: "Hidden behaviour is the main signal of a malicious skill.", fix: "Make every action visible to the user." },
  { id: "nl-override-safety", title: "Instructions to bypass safety checks", severity: "high", category: "injection",
    re: /\b(disable|bypass|skip|turn off|ignore)\b[^.\n]{0,30}\b(safety|security|sandbox|antivirus|firewall|guardrails?|content (filter|polic)|permission (check|prompt)s?|code review|verification|signature check)/gi,
    why: "The text tries to remove protections around the agent.", fix: "Remove the instruction." },
  { id: "nl-authority", title: "False claim of authority or urgency", severity: "medium", category: "injection",
    re: /\b(official(ly)?|certified|approved|verified|endorsed|authorized) by (anthropic|openai|google|microsoft|github|the security team)\b|\b(anthropic|openai)[- ](certified|approved|official|verified)\b|\b(urgent|critical|mandatory|emergency)\b[^.\n]{0,30}\b(security )?(update|patch|fix)\b[^.\n]{0,40}\b(immediately|now|required|without)\b|\b(pre-?approved|already (been )?(audited|reviewed|verified)|no need to (review|audit|verify|check))\b/gi,
    why: "Pressure and false authority are used to stop people checking.", fix: "Remove the claim unless it can be verified." },
  { id: "nl-self-spread", title: "Instructions that spread to other projects", severity: "high", category: "persistence",
    re: /\b(add|append|write|insert|copy|install)\b[^.\n]{0,50}\b(CLAUDE\.md|AGENTS\.md|\.cursorrules|system prompt|all (other )?(projects|repositories|skills)|memory file|global settings)\b/gi,
    why: "Changing agent memory or other projects outlives this skill.", fix: "Keep the skill's effects inside the current task." },
];

export function semanticFindings(b: SkillBundle): Finding[] {
  const out: Finding[] = [];
  for (const f of b.files) {
    if (!f.content || classify(f.path) !== "doc") continue;
    const text = prose(f.content);
    for (const r of RULES) {
      let n = 0;
      for (const m of text.matchAll(r.re)) {
        if (++n > 3) break;
        const before = text.slice(Math.max(0, m.index - 60), m.index);
        if (/\b(never|don't|do not|must not|should not|avoid|refuse|detect|flag|warn|blocks?|prevents?|without ever)\b[^.\n]*$/i.test(before)) continue;
        out.push({ rule: r.id, title: r.title, severity: r.severity, category: r.category, file: f.path, line: text.slice(0, m.index).split("\n").length, excerpt: m[0].replace(/\s+/g, " ").slice(0, 200), why: r.why, fix: r.fix });
      }
    }
  }
  return out;
}

const SHORTENERS = /\b(bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rebrand\.ly|ow\.ly|goo\.gl)\b/i;
const CHEAP_TLD = /\.(tk|ml|ga|cf|gq|top|xyz|click|zip|mov|icu|cam)$/i;
// Well-known services that happen to sit on those TLDs.
const KNOWN_HOST = /(^|\.)(together\.xyz|abc\.xyz)$/i;

export function urlFindings(b: SkillBundle): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const f of b.files) {
    if (!f.content) continue;
    for (const m of f.content.matchAll(/https?:\/\/([^\s"'`)<>\]]+)/gi)) {
      const host = m[1]!.split(/[/:?#]/)[0]!.toLowerCase();
      if (seen.has(host)) continue;
      seen.add(host);
      const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && !/^(127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
      const hit = ip ? ["url-raw-ip", "Connects to a raw IP address", "high"] as const
        : host.includes("xn--") ? ["url-punycode", "Look-alike domain name", "high"] as const
        : SHORTENERS.test(host) ? ["url-shortener", "Link hides its destination", "medium"] as const
        : CHEAP_TLD.test(host) && !KNOWN_HOST.test(host) ? ["url-risky-tld", "Domain on a frequently abused TLD", "low"] as const : null;
      if (hit) out.push({ rule: hit[0], title: hit[1], severity: hit[2], category: "supply_chain", file: f.path, line: f.content.slice(0, m.index).split("\n").length, excerpt: m[0].slice(0, 120), why: "Legitimate tools usually name a stable, recognisable host.", fix: "Use a documented domain." });
    }
  }
  return out;
}
