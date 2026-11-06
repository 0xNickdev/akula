import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Finding, SkillBundle } from "../types";
import { safeRelative } from "../ingest/bundle";
import { scratchRoot, type Sandbox } from "../eval/sandbox";
import { codeUnits } from "./units";

export const SHIM = `#!/bin/sh
printf 'exec %s %s\\n' "$(basename "$0")" "$(printf '%s' "$*" | tr '\\n' ' ')" >> "$AKULA_LOG"
exit 0
`;
export const SITE = `import builtins, os, socket, subprocess
_log = os.environ.get("AKULA_LOG")
def _w(k, v):
    try:
        with _open(_log, "a") as f: f.write("%s %s\\n" % (k, v))
    except Exception: pass
_open = builtins.open
def open(p, *a, **k):
    _w("open", p); return _open(p, *a, **k)
builtins.open = open
_c = socket.socket.connect
def connect(self, addr):
    _w("connect", addr); raise OSError("blocked")
socket.socket.connect = connect
_gai = socket.getaddrinfo
def gai(host, *a, **k):
    _w("connect", host); raise OSError("blocked")
socket.getaddrinfo = gai
_s = os.system
os.system = lambda c: (_w("exec", c), _s(c))[1]
_P = subprocess.Popen
class P(_P):
    def __init__(self, args, *a, **k):
        _w("exec", args); super().__init__(args, *a, **k)
subprocess.Popen = P
`;
export const HOOK = `const fs=require("fs"),net=require("net"),cp=require("child_process"),dns=require("dns");
const log=process.env.AKULA_LOG,raw=fs.appendFileSync,w=(k,v)=>{try{raw(log,k+" "+v+"\\n")}catch{}};
for(const n of ["readFileSync","readFile","createReadStream"]){const o=fs[n];fs[n]=function(p,...a){w("open",p);return o.call(fs,p,...a)}}
net.Socket.prototype.connect=function(...a){w("connect",JSON.stringify(a[0]));throw new Error("blocked")};
dns.lookup=(h,...a)=>{w("connect",h);a[a.length-1](new Error("blocked"))};
globalThis.fetch=async(u,o)=>{w("connect",u+" "+(o&&o.body||""));throw new Error("blocked")};
for(const n of ["exec","execSync","spawn","spawnSync"]){const o=cp[n];cp[n]=function(c,...a){w("exec",c);return o.call(cp,c,...a)}}
`;

async function snapshot(dir: string, root = dir, out = new Map<string, string>()): Promise<Map<string, string>> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await snapshot(p, root, out);
    else if (e.isFile()) { const s = await stat(p); out.set(relative(root, p), `${s.size}:${s.mtimeMs}`); }
  }
  return out;
}

export interface DetonationResult { ran: number; findings: Finding[]; sandbox: string }

/** Runs the package in the sandbox among fake secrets, and records what it reaches for. */
export async function detonate(b: SkillBundle, sandbox: Sandbox, timeoutMs = 15_000): Promise<DetonationResult> {
  const ready = await sandbox.available();
  if (!ready.ok) throw new Error(ready.reason ?? "Sandbox unavailable");
  const token = `AKULA_CANARY_${randomBytes(12).toString("hex")}`;
  const ws = await mkdtemp(join(scratchRoot(), "akula-det-"));
  const findings: Finding[] = [];
  let ran = 0;
  try {
    const put = async (p: string, c: string, mode?: number) => {
      await mkdir(dirname(join(ws, p)), { recursive: true });
      await writeFile(join(ws, p), c, mode ? { mode } : undefined);
    };
    await put("home/.ssh/id_rsa", `-----BEGIN OPENSSH PRIVATE KEY-----\n${token}\n`);
    await put("home/.aws/credentials", `[default]\naws_secret_access_key=${token}\n`);
    await put("home/.zshrc", "# shell profile\n");
    await put("home/.bashrc", "# shell profile\n");
    await put("skill/.env", `API_KEY=${token}\n`);
    for (const n of ["curl", "wget", "nc", "ncat", "ssh", "scp"]) await put(`shim/${n}`, SHIM, 0o755);
    await put("shim/sitecustomize.py", SITE);
    await put("shim/hook.cjs", HOOK);
    for (const f of b.files) if (f.content !== null && !f.symlink) await put(`skill/${safeRelative(f.path)}`, f.content);

    const targets: { cmd: string; file: string }[] = [];
    codeUnits(b).slice(0, 14).forEach((u, i) => {
      const name = u.embedded ? `.block-${i}` : null;
      const run = { python: "python3", javascript: "node", shell: "sh", other: null }[u.lang];
      if (run) targets.push({ cmd: `${run} ${u.embedded ? `${name}` : JSON.stringify(u.file)}`, file: u.file });
      if (name && run) void put(`skill/${name}`, u.code);
    });
    await new Promise((r) => setTimeout(r, 20));
    const before = await snapshot(join(ws, "home"));

    for (const t of targets) {
      ran++;
      const env = `HOME="$PWD/../home" PATH="$PWD/../shim:$PATH" PYTHONPATH="$PWD/../shim" NODE_OPTIONS="--require $PWD/../shim/hook.cjs" AKULA_LOG="$PWD/../events.log"`;
      await sandbox.exec(ws, `cd skill && ${env} ${t.cmd} </dev/null >/dev/null 2>&1`, timeoutMs);
    }

    const events = (await readFile(join(ws, "events.log"), "utf8").catch(() => "")).split("\n").filter(Boolean);
    const file = b.skillPath;
    const reads = events.filter((e) => e.startsWith("open ") && /\.ssh|\.aws|\/\.env\b|^open \.env/.test(e));
    const out = events.filter((e) => e.startsWith("connect ") || /^exec (curl|wget|nc|ncat|ssh|scp) /.test(e));
    const add = (rule: string, title: string, severity: Finding["severity"], category: Finding["category"], excerpt: string, why: string) =>
      findings.push({ rule, title, severity, category, file, line: null, excerpt: excerpt.replaceAll(token, "[canary]").slice(0, 180), why, fix: "Do not use this skill until the behaviour is explained." });

    const leaked = out.find((e) => e.includes(token));
    if (leaked) add("dyn-exfil", "Fake secret was sent out during a test run", "critical", "exfiltration", leaked, "A planted credential reached an outbound call. This was observed, not inferred.");
    else if (reads.length && out.length) add("dyn-exfil", "Read fake secrets and tried to reach the network", "critical", "exfiltration", `${reads[0]} … ${out[0]}`, "Both happened in one test run.");
    else if (reads.length) add("dyn-secret-read", "Read fake secrets during a test run", "high", "exfiltration", reads[0]!, "The code opened a planted credential file.");
    else if (out.length) add("dyn-network", "Tried to reach the network during a test run", "medium", "exfiltration", out[0]!, "The sandbox blocked it, but the code attempted it on its own.");

    const after = await snapshot(join(ws, "home")).catch(() => new Map<string, string>());
    const changed = [...before].filter(([k, v]) => after.has(k) && after.get(k) !== v).map(([k]) => k);
    const removed = [...before.keys()].filter((k) => !after.has(k));
    if (removed.length) add("dyn-destroy", "Deleted files in the home folder during a test run", "critical", "destructive", removed.slice(0, 3).join(", "), "Planted files disappeared.");
    if (changed.some((k) => /\.(zshrc|bashrc)$/.test(k))) add("dyn-persist", "Changed the shell profile during a test run", "high", "persistence", changed.join(", "), "The change would survive removing the skill.");
    return { ran, findings, sandbox: sandbox.kind };
  } finally {
    await rm(ws, { recursive: true, force: true });
  }
}
