import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { pack } from "tar-stream";
import { bundleFromUpload, IngestError, safeRelative } from "@/core/ingest/bundle";
import { findSkills, parseGithubUrl, readTarball } from "@/core/ingest/github";

describe("safe paths", () => {
  it.each(["../x", "a/../../x", "/etc/passwd", "C:/x"])("rejects %s", (p) => {
    expect(() => safeRelative(p)).toThrow(IngestError);
  });
});

describe("github urls", () => {
  it("parses repo, tree and blob links", () => {
    expect(parseGithubUrl("https://github.com/a/b.git")).toMatchObject({ owner: "a", repo: "b", ref: null });
    expect(parseGithubUrl("https://github.com/a/b/tree/main/skills/x")).toMatchObject({ ref: "main", path: "skills/x" });
    expect(parseGithubUrl("https://github.com/a/b/blob/main/skills/x/SKILL.md")).toMatchObject({ path: "skills/x" });
  });
  it.each(["http://github.com/a/b", "https://evil.com/a/b", "https://github.com.evil.com/a/b", "https://169.254.169.254/a/b", "not a url"])("rejects %s", (u) => {
    expect(() => parseGithubUrl(u)).toThrow(IngestError);
  });
});

describe("bundle hash", () => {
  const f = (c: string) => bundleFromUpload([{ path: "SKILL.md", content: "---\nname: a\ndescription: b\n---\n" }, { path: "x.sh", content: c }]);
  it("changes when any file changes", () => {
    expect(f("one").hash).not.toBe(f("two").hash);
    expect(f("one").hash).toBe(f("one").hash);
  });
  it("needs a SKILL.md", () => {
    expect(() => bundleFromUpload([{ path: "README.md", content: "x" }])).toThrow(IngestError);
  });
  it("survives broken frontmatter", () => {
    const b = bundleFromUpload([{ path: "SKILL.md", content: "---\nname: [oops\n---\nbody" }]);
    expect(b.frontmatterError).toBeTruthy();
  });
});

describe("tarball", () => {
  it("reads files in memory and records symlinks", async () => {
    const p = pack();
    p.entry({ name: "repo-abc/skills/x/SKILL.md" }, "hello");
    p.entry({ name: "repo-abc/node_modules/y/SKILL.md" }, "skip");
    p.entry({ name: "repo-abc/skills/x/l", type: "symlink", linkname: "/etc/passwd" });
    p.finalize();
    const chunks: Buffer[] = [];
    for await (const c of p) chunks.push(c as Buffer);
    const { files } = await readTarball(Readable.from(gzipSync(Buffer.concat(chunks))));
    expect(findSkills(files, null)).toEqual(["skills/x/SKILL.md"]);
    expect(files.find((f) => f.path === "skills/x/l")?.symlink).toBe("/etc/passwd");
  });
  it("reports a corrupt archive", async () => {
    await expect(readTarball(Readable.from(Buffer.from("not gzip")))).rejects.toThrow(IngestError);
  });
});
