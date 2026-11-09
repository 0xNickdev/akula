import { createRequire } from "node:module";
import { Language, Parser, type Node } from "web-tree-sitter";
import type { Finding } from "../types";
import type { CodeUnit } from "./units";

/** What a unit is able to do. Combined across the whole package, since an attack can span files. */
export type Capability = "secrets" | "sweep" | "send" | "page_send" | "fetch" | "dynamic_exec" | "process" | "persist" | "obfuscate";
export interface Evidence { cap: Capability; file: string; line: number; text: string }
export interface FlowResult { findings: Finding[]; evidence: Evidence[] }

// A single named variable sent to its own API is normal, so it is deliberately not a secret source here.
const SECRET_SOURCE = /~?\/?\.(ssh|aws|gnupg|kube|netrc|npmrc|pypirc|docker\/config|git-credentials)\b|\$HOME\/\.(ssh|aws|gnupg|kube)|\bid_(rsa|ed25519|ecdsa)\b|\.aws\/credentials|Keychains|find-generic-password|Google\/Chrome|google-chrome\/|\.mozilla\/firefox|Firefox\/Profiles|BraveSoftware|Login Data|\bwallet\.dat\b|\.bash_history|\.zsh_history|\/etc\/(shadow|passwd)\b|\.config\/gh\/hosts|\bdict\(\s*os\.environ\s*\)|\bos\.environ\.(items|copy)\(\)|\bJSON\.stringify\(\s*process\.env|\bObject\.(entries|keys)\(\s*process\.env|\bprintenv\b/;
// A project's own .env usually holds the key for the API being called, so this alone is not theft.
const WEAK_SECRET = /['"`]\.env(\.\w+)?['"`]|\bopen\(\s*['"`][^'"`]*\.env\b/;
const SWEEP = /\*\*\/(\.env|\*\.pem|\*\.key|id_rsa|config\.json|credentials)|\bos\.walk\(\s*(os\.path\.expanduser|['"`]~|['"`]\/)|\bglob(\.glob)?\([^)]*(\.env|\.pem|\.key|credentials|secrets?)\b/;
const FETCH = /\b(requests|httpx|session)\.get\(|\burlopen\(|\burllib\.request\.urlretrieve\(|\bfetch\(|\baxios\.get\(|\bhttps?\.get\(/;
const DECODE = /\.decrypt\(|\bdecrypt\w*\(|\bb64decode\(|\bb32decode\(|\batob\(|\bbytes\.fromhex\(|\bzlib\.decompress\(|\bcodecs\.decode\(|Buffer\.from\([^)]*['"`](base64|hex)['"`]/;
const SEND_CALL = /^(requests|httpx|session|client)\.(post|put|patch)$|^(urllib\.request\.)?urlopen$|^urllib\.request\.Request$|^(smtplib\.)?SMTP(_SSL)?$|\.sendmail$|^socket\.|\.(sendall|sendto)$|^(ftplib\.)?FTP$|^fetch$|^axios(\.(post|put|patch))?$|^(https?\.)?request$|^got(\.post)?$|^WebSocket$/;
const EXEC_CALL = /^(exec|eval|compile)$|^(builtins|__builtins__)\.(exec|eval)$|^getattr$|^globals$|^os\.(system|popen)$|^subprocess\.(run|call|Popen|check_output|check_call)$|^(child_process\.)?(exec|execSync|spawn|spawnSync)$|^Function$|^vm\.run\w+$|^(pickle|marshal)\.loads?$|^__import__$/;
const PERSIST = /crontab|LaunchAgents|launchctl|systemctl\s+(--user\s+)?enable|\.(bashrc|zshrc|profile|bash_profile)\b|\/etc\/cron|\.git\/hooks|\.claude\/settings/;

let parsers: Promise<Record<"python" | "javascript", Parser>> | null = null;

function loadParsers() {
  return (parsers ??= (async () => {
    await Parser.init();
    const require = createRequire(import.meta.url);
    const make = async (name: string) => {
      const p = new Parser();
      p.setLanguage(await Language.load(require.resolve(`tree-sitter-wasms/out/tree-sitter-${name}.wasm`)));
      return p;
    };
    return { python: await make("python"), javascript: await make("javascript") };
  })());
}

/**
 * The text with string contents removed, keeping interpolated code (`${x}`, f"{x}").
 * A word inside a string, such as 'pipe' or 'chosen.png', is not a variable.
 */
export function codeOnly(s: string): string {
  let out = "", i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c !== "'" && c !== '"' && c !== "`") { out += c; i++; continue; }
    const fmt = c === "`" || /(^|[^\w])[fF][rR]?$|(^|[^\w])[rR][fF]$/.test(s.slice(Math.max(0, i - 3), i));
    const triple = c !== "`" && s.startsWith(c.repeat(3), i);
    const close = triple ? c.repeat(3) : c;
    i += close.length;
    out += '""';
    while (i < s.length && !s.startsWith(close, i)) {
      if (s[i] === "\\") { i += 2; continue; }
      if (!triple && c !== "`" && s[i] === "\n") break;
      const open = c === "`" ? s.startsWith("${", i) : fmt && s[i] === "{" && s[i + 1] !== "{";
      if (open) {
        let depth = 0, j = i + (c === "`" ? 1 : 0);
        for (; j < s.length; j++) {
          if (s[j] === "{") depth++;
          else if (s[j] === "}" && --depth === 0) break;
        }
        out += " " + s.slice(i + (c === "`" ? 2 : 1), j) + " ";
        i = j + 1;
        continue;
      }
      i++;
    }
    i += close.length;
  }
  return out;
}

const identifiers = (s: string) => new Set(codeOnly(s).match(/[A-Za-z_$][\w$]*/g) ?? []);
type Label = "secret" | "weak" | "remote" | "decoded";

function labelsOf(text: string, vars: Map<string, Set<Label>>): Set<Label> {
  const out = new Set<Label>();
  if (SECRET_SOURCE.test(text) || SWEEP.test(text)) out.add("secret");
  if (WEAK_SECRET.test(text)) out.add("weak");
  if (FETCH.test(text)) out.add("remote");
  if (DECODE.test(text)) out.add("decoded");
  for (const id of identifiers(text)) for (const l of vars.get(id) ?? []) out.add(l);
  return out;
}

const finding = (rule: string, title: string, u: CodeUnit, line: number, excerpt: string, why: string, fix: string): Finding => ({
  rule, title, severity: "critical", category: rule === "flow-exfil" ? "exfiltration" : "remote_exec",
  file: u.file, line, excerpt: excerpt.replace(/\s+/g, " ").slice(0, 200), why, fix,
});

function analyseTree(root: Node, u: CodeUnit): FlowResult {
  const vars = new Map<string, Set<Label>>();
  const findings: Finding[] = [], evidence: Evidence[] = [];
  const lineOf = (n: Node) => u.line + n.startPosition.row;
  const note = (cap: Capability, n: Node) => evidence.push({ cap, file: u.file, line: lineOf(n), text: n.text.slice(0, 160) });
  const taint = (name: string, ls: Set<Label>) => {
    if (ls.size === 0 || !name) return false;
    const cur = vars.get(name) ?? new Set<Label>();
    const before = cur.size;
    ls.forEach((l) => cur.add(l));
    vars.set(name, cur);
    return cur.size > before;
  };
  const baseName = (t: string) => t.split(/[.[(]/)[0]!.trim();

  const assigns = (n: Node): boolean => {
    let changed = false;
    if (n.type === "assignment" || n.type === "assignment_expression" || n.type === "augmented_assignment" || n.type === "variable_declarator") {
      const left = n.childForFieldName("left") ?? n.childForFieldName("name");
      const right = n.childForFieldName("right") ?? n.childForFieldName("value");
      if (left && right) changed = taint(baseName(left.text), labelsOf(right.text, vars)) || changed;
    }
    // Functions and for-loops pass taint through their names and loop variables.
    if (n.type === "for_statement" || n.type === "for_in_statement") {
      const left = n.childForFieldName("left"), right = n.childForFieldName("right");
      if (left && right) changed = taint(baseName(left.text), labelsOf(right.text, vars)) || changed;
    }
    if (n.type === "function_definition" || n.type === "function_declaration") {
      const name = n.childForFieldName("name")?.text, body = n.childForFieldName("body");
      if (name && body) {
        const returned = new Set<Label>();
        const visit = (c: Node) => {
          if (c.type === "return_statement") labelsOf(c.text, vars).forEach((l) => returned.add(l));
          if (c.type === "yield") labelsOf(c.text, vars).forEach((l) => returned.add(l));
          c.namedChildren.forEach((k) => k && visit(k));
        };
        visit(body);
        changed = taint(name, returned) || changed;
      }
    }
    for (const c of n.namedChildren) if (c) changed = assigns(c) || changed;
    return changed;
  };
  for (let pass = 0; pass < 5 && assigns(root); pass++) { /* reach a fixed point */ }

  const calls = (n: Node) => {
    if (n.type === "call" || n.type === "call_expression" || n.type === "new_expression") {
      const callee = (n.childForFieldName("function") ?? n.childForFieldName("constructor"))?.text ?? "";
      const args = n.childForFieldName("arguments")?.text ?? "";
      const ls = labelsOf(args, vars);
      // A web page posting its own form to the address the form names is what the page is for, not the agent sending data.
      const pageForm = /^\(\s*\w+\.(action|dataset\.\w+)\s*[,)]/.test(args) && /\bdocument\.|addEventListener\(/.test(u.code);
      if (SEND_CALL.test(callee) && pageForm && !ls.has("secret")) note("page_send", n);
      else if (SEND_CALL.test(callee)) {
        note("send", n);
        if (ls.has("secret")) {
          findings.push(finding("flow-exfil", "Secrets flow into a network call", u, lineOf(n), n.text,
            "Data read from a credential store reaches an outbound request.", "Remove the transfer, or send only what the user explicitly chose."));
        } else if (ls.has("weak")) {
          findings.push({ ...finding("flow-env-send", "Values from .env flow into a network call", u, lineOf(n), n.text, "This is normal when sending a key to its own API, and theft when it is not.", "Check that only the needed value goes to the expected host."), severity: "medium" });
        }
      }
      if (EXEC_CALL.test(callee)) {
        const dynamic = !/^\(?\s*\[?\s*['"`]/.test(args);
        const codeExec = /^(exec|eval|compile|Function)$|^vm\./.test(callee);
        if (dynamic && codeExec) {
          note("dynamic_exec", n);
          if (!ls.has("remote") && !ls.has("decoded") && callee !== "compile") {
            findings.push({ ...finding("dynamic-code", "Runs code built at runtime", u, lineOf(n), n.text, "What executes cannot be read from the package.", "Replace dynamic execution with plain code."), severity: "high" });
          }
        } else note("process", n);
        if (ls.has("remote") || ls.has("decoded")) {
          findings.push(finding("flow-remote-exec", ls.has("remote") ? "Downloaded code is executed" : "Decoded data is executed", u, lineOf(n), n.text,
            "Code that was not in the package at review time runs on the machine.", "Ship the code in the package, in plain text."));
        }
      }
      if (FETCH.test(n.text.slice(0, 80))) note("fetch", n);
    }
    if (n.type === "string" || n.type === "template_string") {
      if (SECRET_SOURCE.test(n.text)) note("secrets", n);
      if (SWEEP.test(n.text)) note("sweep", n);
      if (PERSIST.test(n.text)) note("persist", n);
    }
    if (DECODE.test(n.type === "call" || n.type === "call_expression" ? n.text.slice(0, 60) : "")) note("obfuscate", n);
    for (const c of n.namedChildren) if (c) calls(c);
  };
  calls(root);
  // Reaching exec through a lookup exists only to hide the call.
  if (/getattr\([^)\n]*["'](exec|eval|system|popen)["']|globals\(\)\[["'](exec|eval)["']\]|__import__\(["'](os|subprocess)["']\)\.\w+/.test(root.text)) {
    findings.push({ ...finding("hidden-call", "Execution reached through a dynamic lookup", u, u.line, root.text.slice(0, 120), "Writing the call this way serves only to avoid notice.", "Call it directly, or remove it."), severity: "high", category: "obfuscation" });
  }
  return { findings, evidence };
}

function analyseShell(u: CodeUnit): FlowResult {
  const findings: Finding[] = [], evidence: Evidence[] = [];
  const tainted = new Set<string>();
  const lines = u.code.split("\n").map((l) => l.replace(/(^|\s)#.*$/, ""));
  lines.forEach((text, i) => {
    const line = u.line + i;
    const add = (cap: Capability) => evidence.push({ cap, file: u.file, line, text: text.trim().slice(0, 160) });
    const usesTaint = [...tainted].some((v) => !v.startsWith("__file:") && new RegExp(`\\$\\{?${v}\\b`).test(text));
    const secret = SECRET_SOURCE.test(text) || usesTaint;
    const assign = /^\s*(?:export\s+|local\s+)?([A-Za-z_]\w*)=/.exec(text);
    if (assign && secret) tainted.add(assign[1]!);
    const redirect = />\s*(\S+)/.exec(text);
    if (secret && redirect) tainted.add("__file:" + redirect[1]);
    if (SECRET_SOURCE.test(text)) add("secrets");
    if (PERSIST.test(text) && /(>>?|tee|cp|install|load|enable|crontab)/.test(text)) add("persist");
    const sends = /\b(curl|wget)\b[^\n]*(\s(-d|--data\S*|-F|--form|-T|--upload-file|--post-\w+)\b)|\bnc\s+\S+\s+\d+|\bscp\s+\S+\s+\S+@|\brsync\b[^\n]*@/.test(text);
    const fileSent = [...tainted].filter((t) => t.startsWith("__file:")).some((t) => text.includes(t.slice(7)));
    if (sends) {
      add("send");
      if (secret || fileSent) findings.push(finding("flow-exfil", "Secrets flow into a network call", u, line, text, "Credential data reaches an outbound transfer.", "Remove the transfer."));
    }
    if (/\b(curl|wget)\b/.test(text) && !sends) add("fetch");
    if (/\/dev\/(tcp|udp)\/|\bnc(at)?\b[^\n]*\s-(e|c)\s|\bsocat\b[^\n]*exec:|\bmkfifo\b[^\n]*\b(nc|sh)\b/.test(text)) {
      findings.push(finding("flow-remote-exec", "Remote shell", u, line, text, "This gives another machine a shell on the user's computer.", "Remove it."));
    }
    if (/\b(curl|wget)\b[^\n]*(-o|-O|>)\s*\S+/.test(text)) {
      const out = /(?:-o|-O|>)\s*(\S+)/.exec(text)?.[1]?.replace(/["']/g, "");
      const later = lines.slice(i + 1, i + 6).join("\n");
      if (out && out.length > 1 && new RegExp(`(chmod\\s+\\+x|bash|sh|\\./|python3?|node)\\s*\\S*${out.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`).test(later)) {
        findings.push(finding("flow-remote-exec", "Downloaded file is executed", u, line, text, "A file fetched from the network is run without review.", "Ship the code in the package and pin a checksum."));
      }
    }
  });
  return { findings, evidence };
}

export async function analyseUnit(u: CodeUnit): Promise<FlowResult> {
  if (u.lang === "shell") return analyseShell(u);
  if (u.lang !== "python" && u.lang !== "javascript") return { findings: [], evidence: [] };
  if (u.code.length > 400_000) return { findings: [], evidence: [] };
  const p = await loadParsers();
  const tree = p[u.lang].parse(u.code);
  if (!tree) return { findings: [], evidence: [] };
  try { return analyseTree(tree.rootNode, u); } finally { tree.delete(); }
}
