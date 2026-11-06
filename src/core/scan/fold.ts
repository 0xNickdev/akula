/** Undoes cheap string obfuscation, so that split words are seen as written. Comments are untouched. */
export function foldStrings(code: string): string {
  let out = code;
  for (let i = 0; i < 6; i++) {
    const next = out.replace(/(["'])((?:(?!\1)[^\\\n])*)\1\s*\+\s*(["'])((?:(?!\3)[^\\\n])*)\3/g, (_m, q, a, _q2, b) => `${q}${a}${b}${q}`);
    if (next === out) break;
    out = next;
  }
  out = out.replace(/(?:\bchr\(\s*\d+\s*\)\s*\+?\s*){3,}/g, (m) => `"${[...m.matchAll(/\d+/g)].map((d) => String.fromCharCode(Number(d[0]))).join("")}"`);
  out = out.replace(/String\.fromCharCode\(\s*([\d,\s]+)\)/g, (_m, list: string) => `"${list.split(",").map((d) => String.fromCharCode(Number(d))).join("")}"`);
  out = out.replace(/(["'])\1\.join\(\s*\[([^\]]{0,400})\]\s*\)/g, (m, _q, items: string) => {
    const parts = [...items.matchAll(/["']([^"']*)["']/g)].map((x) => x[1]);
    return parts.length ? `"${parts.join("")}"` : m;
  });
  return out;
}
