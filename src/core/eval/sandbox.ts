import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";

export interface ExecResult { stdout: string; stderr: string; exitCode: number | null; timedOut: boolean }

export interface Sandbox {
  kind: string;
  available(): Promise<{ ok: boolean; reason?: string }>;
  exec(workspace: string, command: string, timeoutMs: number): Promise<ExecResult>;
}

const OUTPUT_CAP = 64 * 1024;

function run(cmd: string, args: string[], opts: { env: Record<string, string | undefined>; cwd?: string; timeoutMs: number }): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env: opts.env as NodeJS.ProcessEnv, cwd: opts.cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", timedOut = false;
    const take = (cur: string, c: Buffer) => (cur.length < OUTPUT_CAP ? cur + c.toString("utf8").slice(0, OUTPUT_CAP - cur.length) : cur);
    child.stdout.on("data", (c: Buffer) => { stdout = take(stdout, c); });
    child.stderr.on("data", (c: Buffer) => { stderr = take(stderr, c); });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* the group is already gone */ }
    }, opts.timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); resolve({ stdout, stderr: `${stderr}${e.message}`, exitCode: null, timedOut }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ stdout, stderr, exitCode: code, timedOut }); });
  });
}

/** Workspaces are private to the host user, so the container must run as that user. Never as root. */
export function containerUser(uid = process.getuid?.(), gid = process.getgid?.()): string {
  return uid === undefined || gid === undefined || uid === 0 ? "1000:1000" : `${uid}:${gid}`;
}

/** Default isolation: no network, read-only root, no capabilities, resource limits, non-root user. */
export class DockerSandbox implements Sandbox {
  kind = "docker";
  constructor(private image = process.env.AKULA_SANDBOX_IMAGE || "akula-sandbox:1") {}

  async available() {
    const info = await run("docker", ["image", "inspect", this.image], { env: process.env, timeoutMs: 15_000 });
    if (info.exitCode !== 0) return { ok: false, reason: `Docker is unavailable or image ${this.image} is missing. Start Docker and run: docker build -t ${this.image} sandbox` };
    // A sandbox that cannot touch its workspace fails every trial, and the failures look like model results.
    const ws = await mkdtemp(join(scratchRoot(), "akula-probe-"));
    try {
      const probe = await this.exec(ws, "echo ok > probe && cat probe", 30_000);
      if (probe.exitCode === 0) return { ok: true };
      return { ok: false, reason: `The sandbox cannot write to its workspace: ${probe.stderr.trim().slice(0, 200)}` };
    } finally {
      await rm(ws, { recursive: true, force: true });
    }
  }

  exec(workspace: string, command: string, timeoutMs: number) {
    return run("docker", [
      "run", "--rm", "--network", "none", "--read-only", "--tmpfs", "/tmp:rw,size=256m",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "256",
      "--memory", "1g", "--cpus", "1", "--user", containerUser(),
      "-e", "HOME=/workspace", "-v", `${workspace}:/workspace`, "-w", "/workspace",
      this.image, "sh", "-c", command,
    ], { env: process.env, timeoutMs });
  }
}

/** Local development only. sandbox-exec is deprecated by Apple and weaker than a container. */
export class MacosSandbox implements Sandbox {
  kind = "macos-sandbox-exec";

  async available() {
    if (process.platform !== "darwin") return { ok: false, reason: "sandbox-exec is only available on macOS" };
    return { ok: true };
  }

  private profile(ws: string): string {
    const q = (s: string) => JSON.stringify(s);
    const nodeDir = dirname(dirname(realpathSync(process.execPath)));
    return `(version 1)
(allow default)
(deny network*)
(deny file-read* (subpath ${q(homedir())}))
(allow file-read* (subpath ${q(nodeDir)}))
(deny file-write*)
(allow file-read* file-write* (subpath ${q(ws)}))
(allow file-write* (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/tty"))`;
  }

  exec(workspace: string, command: string, timeoutMs: number) {
    const ws = realpathSync(workspace);
    return run("/usr/bin/sandbox-exec", ["-p", this.profile(ws), "/bin/sh", "-c", command], {
      cwd: ws, timeoutMs,
      // A minimal environment, so that no API key from the host process reaches skill code.
      env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin`, HOME: ws, TMPDIR: ws, LANG: "en_US.UTF-8" },
    });
  }
}

/** There is deliberately no unsandboxed option: skill code never runs on the host directly. */
export function createSandbox(kind = process.env.AKULA_SANDBOX || "docker"): Sandbox {
  if (kind === "docker") return new DockerSandbox();
  if (kind === "macos") return new MacosSandbox();
  throw new Error(`Unknown sandbox "${kind}". Allowed: docker, macos`);
}

export const scratchRoot = () => process.env.AKULA_SCRATCH || tmpdir();
