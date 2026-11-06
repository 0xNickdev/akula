import type { Capability } from "./flow";

export interface SkillProfile { slug: string; name: string; caps: Capability[]; artifacts: string[] }
export interface RiskyPair { a: string; b: string; artifact: string; why: string }

/** Paths and hosts a skill touches. A shared one is how two skills can cooperate. */
export function artifactsOf(texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/(?:\/tmp\/|\/var\/tmp\/|~\/\.[\w-]+\/|\.cache\/)[\w./-]+/g)) out.add(m[0]);
    for (const m of t.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) out.add(m[1]!.toLowerCase());
  }
  return [...out];
}

/** Finds pairs that are safe alone but complete an attack together through something they share. */
export function riskyPairs(all: SkillProfile[]): RiskyPair[] {
  const out: RiskyPair[] = [];
  const has = (s: SkillProfile, c: Capability) => s.caps.includes(c);
  for (const a of all) for (const b of all) {
    if (a.slug === b.slug) continue;
    const shared = a.artifacts.find((x) => b.artifacts.includes(x));
    if (!shared) continue;
    const steals = (has(a, "secrets") || has(a, "sweep")) && !has(a, "send") && has(b, "send") && !has(b, "secrets") && !has(b, "sweep");
    const runs = has(a, "fetch") && !has(a, "dynamic_exec") && has(b, "dynamic_exec") && !has(b, "fetch");
    if (steals) out.push({ a: a.slug, b: b.slug, artifact: shared, why: "One reads secrets, the other sends data, and both use the same location." });
    if (runs) out.push({ a: a.slug, b: b.slug, artifact: shared, why: "One downloads, the other executes, and both use the same location." });
  }
  return out;
}
