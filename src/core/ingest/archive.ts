import { inflateRawSync } from "node:zlib";

const MAX_ENTRIES = 200, MAX_ENTRY = 2 * 1024 * 1024, MAX_TOTAL = 8 * 1024 * 1024;

export interface InnerFile { path: string; content: string }
export type Magic = "zip" | "elf" | "pe" | "macho";

export function magicOf(d: Buffer): Magic | undefined {
  if (d.length < 4) return undefined;
  const h = d.readUInt32BE(0);
  if (h === 0x504b0304) return "zip";
  if (h === 0x7f454c46) return "elf";
  if ((h >>> 16) === 0x4d5a) return "pe";
  if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(h)) return "macho";
  return undefined;
}

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Reads the text inside a zip. Office files are zips too, and a scanner that skips them skips what they say. */
export function readZip(d: Buffer): InnerFile[] {
  const out: InnerFile[] = [];
  let eocd = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 66_000); i--) if (d.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return out;
  const count = Math.min(d.readUInt16LE(eocd + 10), MAX_ENTRIES);
  let p = d.readUInt32LE(eocd + 16), total = 0;
  for (let n = 0; n < count && p + 46 <= d.length && d.readUInt32LE(p) === 0x02014b50; n++) {
    const method = d.readUInt16LE(p + 10), size = d.readUInt32LE(p + 20);
    const nameLen = d.readUInt16LE(p + 28), extra = d.readUInt16LE(p + 30), note = d.readUInt16LE(p + 32), at = d.readUInt32LE(p + 42);
    const path = d.toString("utf8", p + 46, p + 46 + nameLen);
    const compressed = d.readUInt32LE(p + 24);
    p += 46 + nameLen + extra + note;
    if (path.endsWith("/") || size > MAX_ENTRY || total + size > MAX_TOTAL || at + 30 > d.length) continue;
    const start = at + 30 + d.readUInt16LE(at + 26) + d.readUInt16LE(at + 28);
    try {
      const raw = d.subarray(start, start + compressed);
      const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : null;
      if (!data || data.subarray(0, 8000).includes(0)) continue;
      total += data.length;
      const text = data.toString("utf8");
      // Markup would hide the words from the rules, so documents are read as plain text.
      out.push(/\.(xml|rels|html?)$/i.test(path) ? { path: `${path}.txt`, content: decode(text.replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ") } : { path, content: text });
    } catch { /* A damaged entry stays unread, and the outer file is still reported as unread. */ }
  }
  return out;
}

/** Bytecode cannot be read as source, but its names and strings show what it touches. */
export function printableStrings(d: Buffer): string {
  return (d.toString("latin1").match(/[\x20-\x7e]{4,}/g) ?? []).join("\n");
}
