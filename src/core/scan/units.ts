import type { SkillBundle } from "../types";
import { classify } from "./scan";
import { foldStrings } from "./fold";

export type Lang = "python" | "javascript" | "shell" | "other";

/** A piece of executable text, from a script file or from a code block inside a document. */
export interface CodeUnit { file: string; line: number; lang: Lang; code: string; embedded: boolean }

const BY_EXT: [RegExp, Lang][] = [[/\.py$/i, "python"], [/\.(m|c)?[jt]sx?$/i, "javascript"], [/\.(sh|bash|zsh)$/i, "shell"]];
const BY_FENCE: Record<string, Lang> = {
  python: "python", py: "python", python3: "python", js: "javascript", javascript: "javascript", ts: "javascript", typescript: "javascript", node: "javascript", jsx: "javascript", tsx: "javascript",
  bash: "shell", sh: "shell", shell: "shell", zsh: "shell", console: "shell",
};

function guess(code: string): Lang {
  if (/^\s*(import \w|from \w+ import|def \w+\(|print\()/m.test(code)) return "python";
  if (/^\s*(const|let|var|function|async function|import .* from|require\()/m.test(code)) return "javascript";
  if (/^\s*(#!\/|curl |wget |sudo |export \w+=|\w+=\$\(|if \[|for \w+ in |echo )/m.test(code)) return "shell";
  return "other";
}

export function codeUnits(b: SkillBundle): CodeUnit[] {
  const out: CodeUnit[] = [];
  for (const f of b.files) {
    if (f.content === null) continue;
    const cls = classify(f.path);
    if (cls === "script") {
      const lang = BY_EXT.find(([re]) => re.test(f.path))?.[1] ?? guess(f.content);
      out.push({ file: f.path, line: 1, lang, code: foldStrings(f.content), embedded: false });
    } else if (cls === "doc") {
      for (const m of f.content.matchAll(/^ {0,3}(`{3,}|~{3,})[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)^ {0,3}\1[`~]*[ \t]*$/gm)) {
        const code = m[3] ?? "";
        if (!code.trim()) continue;
        const line = f.content.slice(0, m.index).split("\n").length + 1;
        const tag = (m[2] ?? "").toLowerCase();
        out.push({ file: f.path, line, lang: BY_FENCE[tag] ?? guess(code), code: foldStrings(code), embedded: true });
      }
    }
  }
  return out;
}
