import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import type { BundleFile, SkillBundle, SkillSource } from "../types";
import { magicOf, printableStrings, readZip } from "./archive";

export const LIMITS = {
  maxFiles: 400,
  maxFileBytes: 2 * 1024 * 1024,
  maxBundleBytes: 24 * 1024 * 1024,
};

export class IngestError extends Error {}

export interface RawFile {
  path: string;
  data: Buffer;
  symlink?: string;
}

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** Rejects absolute paths and traversal; returns a normalised relative path. */
export function safeRelative(p: string): string {
  const norm = p.replace(/\\/g, "/").replace(/^\.\//, "");
  const parts = norm.split("/");
  if (!norm || norm.startsWith("/") || /^[a-zA-Z]:/.test(norm) || parts.includes("..")) {
    throw new IngestError(`Invalid path in bundle: ${p}`);
  }
  return parts.filter((s) => s && s !== ".").join("/");
}

function isBinary(data: Buffer): boolean {
  const sample = data.subarray(0, 8000);
  return sample.includes(0);
}

export function parseFrontmatter(text: string): { data: Record<string, unknown>; error: string | null; body: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return { data: {}, error: "No frontmatter block", body: text };
  const body = text.slice(m[0].length);
  try {
    const parsed = parseYaml(m[1] ?? "");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { data: parsed as Record<string, unknown>, error: null, body };
    }
    return { data: {}, error: "Frontmatter is not an object", body };
  } catch (e) {
    return { data: {}, error: `Frontmatter could not be parsed: ${(e as Error).message.split("\n")[0]}`, body };
  }
}

function toBundleFile(f: RawFile): BundleFile {
  const oversize = f.data.length > LIMITS.maxFileBytes;
  const binary = isBinary(f.data);
  const magic = magicOf(f.data);
  const inner = oversize ? [] : magic === "zip" ? readZip(f.data) : /\.py[co]$/i.test(f.path) ? [{ path: "strings.txt", content: printableStrings(f.data) }] : [];
  return {
    path: f.path,
    size: f.data.length,
    sha256: sha256(f.data),
    content: oversize || binary ? null : f.data.toString("utf8"),
    binary,
    oversize,
    ...(f.symlink ? { symlink: f.symlink } : {}),
    ...(magic ? { magic } : {}),
    ...(inner.length ? { inner } : {}),
  };
}

/** Builds a bundle from raw files. `skillPath` is the SKILL.md path; paths become relative to its folder. */
export function buildBundle(raw: RawFile[], skillPath: string, source: SkillSource): SkillBundle {
  const dir = skillPath.includes("/") ? skillPath.slice(0, skillPath.lastIndexOf("/") + 1) : "";
  const inside = raw
    .filter((f) => f.path.startsWith(dir))
    .map((f) => ({ ...f, path: safeRelative(f.path.slice(dir.length)) }));
  if (inside.length > LIMITS.maxFiles) throw new IngestError(`Bundle has more than ${LIMITS.maxFiles} files`);
  const total = inside.reduce((n, f) => n + f.data.length, 0);
  if (total > LIMITS.maxBundleBytes) throw new IngestError("Bundle is larger than 24 MB");

  const files = inside.map(toBundleFile).sort((a, b) => a.path.localeCompare(b.path));
  const skill = files.find((f) => f.path === skillPath.slice(dir.length));
  if (!skill) throw new IngestError("No SKILL.md in bundle");
  if (skill.content === null) throw new IngestError("SKILL.md is binary or too large");

  const fm = parseFrontmatter(skill.content);
  const folder = dir.split("/").filter(Boolean).pop();
  const name = String(fm.data.name ?? folder ?? source.repo ?? "skill").trim().slice(0, 120);
  const description = String(fm.data.description ?? "").replace(/\s+/g, " ").trim().slice(0, 1024);
  const metaAuthor = (fm.data.metadata as Record<string, unknown> | undefined)?.author;
  const author = source.owner ?? (typeof fm.data.author === "string" ? fm.data.author : typeof metaAuthor === "string" ? metaAuthor : null);
  const hash = sha256(files.map((f) => `${f.path}\0${f.sha256}\0${f.symlink ?? ""}`).join("\n"));

  return {
    name, description, author,
    frontmatter: fm.data, frontmatterError: fm.error,
    skillPath: skillPath.slice(dir.length), files, hash, source,
  };
}

export function bundleFromUpload(files: { path: string; content: string }[]): SkillBundle {
  if (files.length === 0) throw new IngestError("No files provided");
  const raw = files.map((f) => ({ path: safeRelative(f.path), data: Buffer.from(f.content, "utf8") }));
  const skills = raw.filter((f) => f.path === "SKILL.md" || f.path.endsWith("/SKILL.md"));
  const first = skills.sort((a, b) => a.path.length - b.path.length)[0];
  if (!first) throw new IngestError("A SKILL.md file is required");
  return buildBundle(raw, first.path, { kind: "upload" });
}
