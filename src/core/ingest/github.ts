import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { extract } from "tar-stream";
import { buildBundle, IngestError, LIMITS, type RawFile } from "./bundle";
import type { SkillBundle } from "../types";

export interface RepoRef { owner: string; repo: string; ref: string | null; path: string | null }

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|\.next|__pycache__|\.venv|vendor)\//;
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
const MAX_REPO_KEPT_BYTES = 96 * 1024 * 1024;

/** Accepts repository, tree and blob URLs. Only github.com is allowed, which also rules out SSRF. */
export function parseGithubUrl(input: string): RepoRef {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new IngestError("This does not look like a link"); }
  if (url.protocol !== "https:" || !["github.com", "www.github.com"].includes(url.hostname)) {
    throw new IngestError("Only https://github.com/… links are supported for now");
  }
  const seg = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const owner = seg[0];
  const repo = seg[1]?.replace(/\.git$/, "");
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo)) throw new IngestError("The link has no owner and repository");
  if (seg[2] !== "tree" && seg[2] !== "blob") return { owner, repo, ref: null, path: null };
  const ref = seg[3] ?? null;
  if (ref && !/^[A-Za-z0-9_./-]{1,200}$/.test(ref)) throw new IngestError("Invalid branch");
  let path = seg.slice(4).join("/") || null;
  if (path?.endsWith("/SKILL.md")) path = path.slice(0, -"/SKILL.md".length);
  if (path === "SKILL.md") path = null;
  return { owner, repo, ref, path };
}

export interface RepoArchive { files: RawFile[]; commit: string | null }

/** Extracts entirely in memory: nothing from the archive reaches disk and nothing is executed. */
export async function fetchRepo(r: RepoRef): Promise<RepoArchive> {
  const url = `https://codeload.github.com/${r.owner}/${r.repo}/tar.gz/${encodeURI(r.ref ?? "HEAD")}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (res.status === 404) throw new IngestError("Repository or branch not found. Private repositories are not supported");
  if (!res.ok || !res.body) throw new IngestError(`GitHub returned error ${res.status}`);
  return readTarball(Readable.fromWeb(res.body as never));
}

export function readTarball(stream: Readable): Promise<RepoArchive> {
  return new Promise((resolve, reject) => {
    const files: RawFile[] = [];
    let kept = 0, seen = 0, commit: string | null = null;
    const ex = extract();
    const gunzip = createGunzip();
    const fail = (e: Error) => { stream.destroy(); gunzip.destroy(); ex.destroy(); reject(e); };

    ex.on("entry", (header, entry, next) => {
      const paxComment = (header.pax as Record<string, string> | undefined)?.comment;
      if (paxComment && /^[0-9a-f]{40}$/.test(paxComment)) commit = paxComment;
      const path = header.name.split("/").slice(1).join("/");
      const relevant = path && !SKIP_DIR.test(path);
      if (header.type === "symlink" && relevant) {
        files.push({ path, data: Buffer.alloc(0), symlink: header.linkname ?? "?" });
      }
      if (header.type !== "file" || !relevant) { entry.resume(); entry.on("end", next); return; }

      const chunks: Buffer[] = [];
      let size = 0;
      entry.on("data", (chunk: unknown) => {
        const c = chunk as Buffer;
        size += c.length; seen += c.length;
        if (seen > MAX_ARCHIVE_BYTES) return fail(new IngestError("Repository is too large"));
        // Past the per-file limit keep one byte over it, so the file is still marked as oversize.
        if (size <= LIMITS.maxFileBytes + 1) chunks.push(c);
      });
      entry.on("end", () => {
        const data = Buffer.concat(chunks);
        kept += data.length;
        if (kept > MAX_REPO_KEPT_BYTES) return fail(new IngestError("Repository is too large"));
        files.push({ path, data });
        next();
      });
    });
    ex.on("finish", () => resolve({ files, commit }));
    ex.on("error", fail);
    gunzip.on("error", () => fail(new IngestError("Archive is corrupted")));
    stream.on("error", fail);
    stream.pipe(gunzip).pipe(ex);
  });
}

export function findSkills(files: RawFile[], under: string | null): string[] {
  const prefix = under ? `${under.replace(/\/$/, "")}/` : "";
  return files
    .map((f) => f.path)
    .filter((p) => (p === `${prefix}SKILL.md` || (p.startsWith(prefix) && p.endsWith("/SKILL.md"))))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

export function bundleFromRepo(r: RepoRef, archive: RepoArchive, skillPath: string): SkillBundle {
  const folder = skillPath.includes("/") ? skillPath.slice(0, skillPath.lastIndexOf("/")) : "";
  const pin = archive.commit ?? r.ref ?? "HEAD";
  return buildBundle(archive.files, skillPath, {
    kind: "github", owner: r.owner, repo: r.repo, ref: r.ref ?? undefined,
    commit: archive.commit ?? undefined, path: folder || undefined,
    url: `https://github.com/${r.owner}/${r.repo}/tree/${pin}${folder ? `/${folder}` : ""}`,
  });
}
