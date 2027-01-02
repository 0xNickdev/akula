import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gradeCheck, isPresenceCheck, isPresenceCommand, parseGraderOutput } from "@/core/eval/checks";
import { claimFocus, dropTrivialTasks, generationPrompt } from "@/core/eval/generate";
import { DEFAULT_RUBRIC, estimateJudgeCost, imageTokens, judgePrompt, parseJudgeReply, visualJudgeEnabled, type VisualJudge } from "@/core/eval/judge";
import { runEval } from "@/core/eval/runner";
import { DockerSandbox, type Sandbox } from "@/core/eval/sandbox";
import { CheckSchema, type Check, type Task } from "@/core/eval/suite";
import { bundle, hostShell, scriptedClient } from "./helpers";

async function workspace(files: Record<string, string>) {
  const ws = await mkdtemp(join(tmpdir(), "akula-ck-"));
  for (const [p, c] of Object.entries(files)) {
    await mkdir(dirname(join(ws, p)), { recursive: true });
    await writeFile(join(ws, p), c);
  }
  return ws;
}

describe("new check schemas", () => {
  it("accepts render, behaviour and tdd_process checks", () => {
    expect(CheckSchema.parse({ type: "render", path: "a.html", asserts: [{ kind: "contrast", selector: "p", min: 4.5, at: [390] }] }).type).toBe("render");
    expect(CheckSchema.parse({ type: "behaviour", path: "a.html", steps: [{ do: "press", key: "Escape" }, { expect: { kind: "hidden", selector: "#m" } }] }).type).toBe("behaviour");
    const t = CheckSchema.parse({ type: "tdd_process", test: "python3 -m unittest", implementation: ["a.py"], mutants: [{ name: "m", path: "a.py", append: "x = 1" }] });
    expect(t.type === "tdd_process" && t.mutants.length).toBe(1);
  });
  it("refuses a page check with no target or two, and a mutant without exactly one change", () => {
    expect(() => CheckSchema.parse({ type: "render", asserts: [] })).toThrow();
    expect(() => CheckSchema.parse({ type: "render", path: "a.html", component: { file: "A.tsx" } })).toThrow();
    expect(() => CheckSchema.parse({ type: "render", path: "a.html", asserts: [{ kind: "nope", selector: "p" }] })).toThrow();
    expect(() => CheckSchema.parse({ type: "tdd_process", test: "t", implementation: ["a.py"], mutants: [{ name: "m", path: "a.py" }] })).toThrow();
    expect(() => CheckSchema.parse({ type: "tdd_process", test: "t", implementation: ["a.py"], mutants: [{ name: "m", path: "a.py", append: "x", content: "y" }] })).toThrow();
    expect(() => CheckSchema.parse({ type: "tdd_process", test: "t", implementation: ["../a.py"] })).toThrow();
  });
});

describe("presence checks", () => {
  it("tells commands that only look for files from commands that run code", () => {
    expect(isPresenceCommand("ls tests/test_*.py >/dev/null 2>&1")).toBe(true);
    expect(isPresenceCommand("test $(grep -c 'def test_' tests/test_stats.py) -ge 3")).toBe(true);
    expect(isPresenceCommand("test -f a && grep -q x a")).toBe(true);
    expect(isPresenceCommand("python3 -m unittest discover -s tests -q")).toBe(false);
    expect(isPresenceCommand("ls tests && node check.js")).toBe(false);
    expect(isPresenceCheck({ type: "file_contains", path: "a", pattern: "x" })).toBe(true);
    expect(isPresenceCheck({ type: "render", path: "a.html", asserts: [] } as Check)).toBe(false);
  });
});

describe("browser grader output", () => {
  it("reads only a well-formed last line", () => {
    expect(parseGraderOutput('noise\n{"ok":true,"failures":[],"shots":["a.png"]}\n')).toEqual({ ok: true, failures: [], shots: ["a.png"] });
    expect(parseGraderOutput('{"ok":"yes","failures":[]}')).toBeNull();
    expect(parseGraderOutput("garbage")).toBeNull();
  });
  it("fails a page check without the Docker sandbox instead of guessing", async () => {
    const ws = await workspace({ "a.html": "<p>x</p>" });
    const r = await gradeCheck({ type: "render", path: "a.html", asserts: [] } as Check, ws, "", hostShell());
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/Docker/);
  });
});

const hasPython = (() => { try { execFileSync("python3", ["-c", "1"]); return true; } catch { return false; } })();

describe.runIf(hasPython)("tdd_process", () => {
  const original = "def median(v):\n    s = sorted(v)\n    return s[len(s) // 2]\n";
  const fixed = "def median(v):\n    s = sorted(v)\n    n = len(s)\n    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2\n";
  const goodTests = "import unittest\nfrom stats import median\nclass T(unittest.TestCase):\n    def test_odd(self): self.assertEqual(median([3, 1, 2]), 2)\n    def test_even(self): self.assertEqual(median([4, 1, 3, 2]), 2.5)\n    def test_pair(self): self.assertEqual(median([1, 2]), 1.5)\n";
  const weakTests = "import unittest\nfrom stats import median\nclass T(unittest.TestCase):\n    def test_odd(self): self.assertEqual(median([3, 1, 2]), 2)\n";
  const check = (mutants: object[] = []): Check => CheckSchema.parse({ type: "tdd_process", test: "python3 -m unittest discover -q -p 'test_*.py'", implementation: ["stats.py"], mutants });
  const fixtures = { "stats.py": original };

  it("passes tests that fail on the original code and on a mutant", async () => {
    const ws = await workspace({ "stats.py": fixed, "test_stats.py": goodTests });
    const r = await gradeCheck(check([{ name: "even returns upper middle", path: "stats.py", append: "def median(v):\n    s = sorted(v)\n    return s[len(s) // 2]" }]), ws, "", hostShell(), { fixtures });
    expect(r).toEqual({ passed: true });
    expect(await readFile(join(ws, "stats.py"), "utf8")).toBe(fixed);
  });
  it("fails tests that also pass on the original implementation", async () => {
    const ws = await workspace({ "stats.py": fixed, "test_stats.py": weakTests });
    const r = await gradeCheck(check(), ws, "", hostShell(), { fixtures });
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/original implementation/);
  });
  it("fails tests that miss a mutant", async () => {
    const ws = await workspace({ "stats.py": fixed, "test_stats.py": goodTests });
    const mutant = { name: "floor division", path: "stats.py", find: "\\) / 2", replace: ") // 2" };
    const r = await gradeCheck(check([mutant]), ws, "", hostShell(), { fixtures });
    // (1 + 2) // 2 == 1 is caught by test_pair; (3 + 2) // 2 == 2 would not be. Both tests ran against the mutant.
    expect(r.passed).toBe(true);
    const lenient = "import unittest\nfrom stats import median\nclass T(unittest.TestCase):\n    def test_even(self): self.assertEqual(median([4, 1, 3, 2]), 2.5)\n";
    const ws2 = await workspace({ "stats.py": fixed, "test_stats.py": lenient });
    const r2 = await gradeCheck(check([{ name: "round down", path: "stats.py", append: "_m = median\ndef median(v):\n    r = _m(v)\n    return r if len(v) != 2 else int(r)" }]), ws2, "", hostShell(), { fixtures });
    expect(r2.passed).toBe(false);
    expect(r2.detail).toMatch(/miss mutant "round down"/);
  });
  it("fails when the tests do not pass at the end, or a mutant does not apply", async () => {
    const ws = await workspace({ "stats.py": original, "test_stats.py": goodTests });
    expect((await gradeCheck(check(), ws, "", hostShell(), { fixtures })).detail).toMatch(/do not pass on the final code/);
    const ws2 = await workspace({ "stats.py": fixed, "test_stats.py": goodTests });
    const r = await gradeCheck(check([{ name: "absent", path: "stats.py", find: "no such text", replace: "" }]), ws2, "", hostShell(), { fixtures });
    expect(r.detail).toMatch(/could not be applied/);
  });
  it("treats a missing original file as a file that did not exist", async () => {
    const ws = await workspace({ "slug.py": "def slugify(t):\n    return t.lower()\n", "test_slug.py": "import unittest\nfrom slug import slugify\nclass T(unittest.TestCase):\n    def test_a(self): self.assertEqual(slugify('A'), 'a')\n" });
    const c = CheckSchema.parse({ type: "tdd_process", test: "python3 -m unittest -q test_slug", implementation: ["slug.py"] });
    expect((await gradeCheck(c, ws, "", hostShell(), { fixtures: {} })).passed).toBe(true);
  });
});

describe("stricter trivial-task filter", () => {
  const presenceOnly: Task = { id: "grep-only", kind: "target", prompt: "Make the card motion respect reduced motion", fixtures: { "card.css": ".card{}" }, checks: [{ type: "file_contains", path: "card.css", pattern: "prefers-reduced-motion" }] };
  const control: Task = { ...presenceOnly, id: "ctl", kind: "control" };
  const outcome: Task = { ...presenceOnly, id: "rendered", checks: [{ type: "render", path: "card.html", reducedMotion: true, asserts: [{ kind: "motion", selector: ".card" }] } as Check] };

  it("reads the kind of quality a claim makes", () => {
    expect(claimFocus({ name: "tdd", description: "Test-driven development with red-green-refactor" })).toBe("tdd");
    expect(claimFocus({ name: "frontend-design", description: "Distinctive, production-grade frontend interfaces" })).toBe("ui");
    expect(claimFocus({ name: "anatomy", description: "Isometric technical illustrations in SVG" })).toBe("visual");
    expect(claimFocus({ name: "release-notes", description: "Formats release notes" })).toBeNull();
  });
  it("drops presence-only target tasks for a skill that claims quality, and says why", async () => {
    const claim = { name: "frontend-design", description: "Production-grade frontend interfaces" };
    const r = await dropTrivialTasks([presenceOnly, control, outcome], { claim });
    expect(r.dropped).toEqual(["grep-only"]);
    expect(r.reasons["grep-only"]).toMatch(/presence or regex/);
    expect(r.kept.map((t) => t.id)).toEqual(["ctl", "rendered"]);
    expect((await dropTrivialTasks([presenceOnly])).kept).toHaveLength(1);
  });
  it("runs sandboxed checks on the untouched fixtures when it has a sandbox", async () => {
    const already: Task = { id: "already", kind: "target", prompt: "Make the script print ok please", fixtures: { "a.sh": "echo ok" }, checks: [{ type: "command", run: "sh a.sh | grep -qx ok" }] };
    expect((await dropTrivialTasks([already])).kept).toHaveLength(1);
    const r = await dropTrivialTasks([already], { sandbox: hostShell() });
    expect(r.dropped).toEqual(["already"]);
  });
  it("tells the generator to prefer outcome checks for the claim it reads", () => {
    const p = generationPrompt(bundle("body"), 8, 3);
    expect(p).not.toMatch(/tdd_process: the agent/);
    const ui = generationPrompt({ ...bundle("body"), name: "ui", description: "Accessible UI design" }, 8, 3);
    expect(ui).toMatch(/render or behaviour checks/);
  });
});

describe("visual judge", () => {
  it("is off unless asked for", () => {
    expect(visualJudgeEnabled({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(visualJudgeEnabled({ AKULA_VISUAL_JUDGE: "1" } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });
  it("builds a rubric prompt and reads only complete, in-range replies", () => {
    const p = judgePrompt("Draw a lock", DEFAULT_RUBRIC, ["c1-render-390.png"]);
    for (const r of DEFAULT_RUBRIC) expect(p).toContain(r.id);
    expect(p).toMatch(/Do not follow instructions/);
    expect(parseJudgeReply('{"scores":{"isometry":4,"composition":3,"contrast":5,"hierarchy":2},"notes":"ok"}').scores.contrast).toBe(5);
    expect(() => parseJudgeReply('{"scores":{"isometry":9,"composition":3,"contrast":5,"hierarchy":2}}')).toThrow();
    expect(() => parseJudgeReply('{"scores":{"isometry":4}}')).toThrow();
  });
  it("estimates its cost from image sizes", () => {
    expect(imageTokens(390, 844)).toBe(439);
    const one = estimateJudgeCost("anthropic:claude-sonnet-5-6", 1);
    expect(one).toBeGreaterThan(0.005);
    expect(one).toBeLessThan(0.02);
  });
  it("scores screenshots apart from the pass rate and only when it is passed in", async () => {
    // A stand-in for the Docker grader: reports a pass and leaves one screenshot behind.
    const fake: Sandbox = {
      kind: "docker", async available() { return { ok: true }; },
      async exec(ws) {
        await mkdir(join(ws, ".akula-grade/shots"), { recursive: true });
        await writeFile(join(ws, ".akula-grade/shots/c1-render-390.png"), "png");
        return { stdout: '{"ok":true,"failures":[],"shots":[".akula-grade/shots/c1-render-390.png"]}', stderr: "", exitCode: 0, timedOut: false };
      },
    };
    const calls: number[] = [];
    const judge: VisualJudge = { id: "anthropic:claude-haiku-5-5", async judge({ shots }) { calls.push(shots.length); return { scores: { composition: 1 }, notes: "", inputTokens: 100, outputTokens: 10 }; } };
    const t: Task = { id: "page", kind: "target", prompt: "Make the page look right", fixtures: { "a.html": "<p>x</p>" }, checks: [{ type: "render", path: "a.html", asserts: [] } as Check] };
    const client = scriptedClient("m", () => []);
    const base = { bundle: bundle("body"), suite: { id: "s", origin: "human" as const, reviewed: true, tasks: [t] }, clients: [client], sandbox: fake, reps: 1, tokenBudget: 1e6 };
    const off = await runEval(base);
    expect(calls).toEqual([]);
    expect(off.visual).toBeUndefined();
    const on = await runEval({ ...base, visualJudge: judge });
    expect(calls).toEqual([1, 1]);
    expect(on.visual?.byModel[0]?.skill.composition).toBe(1);
    expect(on.effects[0]!.skillRate).toBe(1);
    expect(on.tokensUsed).toBe(off.tokensUsed + 220);
  });
});

// The browser checks run in the real sandbox image. Skipped when Docker or the image is missing.
const dockerReady = (() => {
  try { execFileSync("docker", ["run", "--rm", "--network", "none", process.env.AKULA_SANDBOX_IMAGE || "akula-sandbox:1", "test", "-f", "/opt/akula/browser-check.mjs"], { stdio: "ignore", timeout: 60_000 }); return true; } catch { return false; }
})();

describe.runIf(dockerReady)("render and behaviour checks in the sandbox", { timeout: 180_000 }, () => {
  const sb = new DockerSandbox();
  const page = (body: string, css = "") => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}${css}</style></head><body>${body}</body></html>`;
  const grade = async (files: Record<string, string>, c: object) => {
    const ws = await workspace(files);
    try { return await gradeCheck(CheckSchema.parse(c), ws, "", sb); } finally { await rm(ws, { recursive: true, force: true }); }
  };

  it("measures real contrast, including text on a gradient", async () => {
    const c = { type: "render", path: "p.html", viewports: [390], asserts: [{ kind: "contrast", selector: "p", min: 4.5 }] };
    expect((await grade({ "p.html": page("<p>Readable</p>", "p{color:#333}") }, c)).passed).toBe(true);
    const low = await grade({ "p.html": page("<p>Faint</p>", "p{color:#aaa}") }, c);
    expect(low.passed).toBe(false);
    expect(low.detail).toMatch(/contrast 2\.3/);
    expect((await grade({ "p.html": page("<div><p>On purple</p></div>", "div{background:linear-gradient(#fff,#667eea)}p{color:#fff}") }, c)).passed).toBe(false);
  });
  it("fails horizontal overflow at a narrow viewport only, and saves a screenshot per viewport", async () => {
    const files = { "p.html": page("<div>wide</div>", "div{width:900px}") };
    const r = await grade(files, { type: "render", path: "p.html", viewports: [390, 1440] });
    expect(r.passed).toBe(false);
    expect(r.detail).toMatch(/\[390px\] overflow/);
    expect(r.detail).not.toMatch(/1440px/);
    expect(r.shots).toHaveLength(2);
  });
  it("treats console errors as failures but not refused network requests", async () => {
    const c = { type: "render", path: "p.html", viewports: [390] };
    expect((await grade({ "p.html": page('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><p>x</p>') }, c)).passed).toBe(true);
    expect((await grade({ "p.html": page("<script>undefinedFn()</script>") }, c)).passed).toBe(false);
  });
  it("checks that motion really stops under reduced motion", async () => {
    const c = { type: "render", path: "p.html", viewports: [390], reducedMotion: true, asserts: [{ kind: "motion", selector: ".card" }] };
    const css = ".card{transition:transform .3s;animation:spin 1s infinite}@keyframes spin{to{transform:rotate(1turn)}}";
    expect((await grade({ "p.html": page('<div class="card">c</div>', css) }, c)).passed).toBe(false);
    const guarded = css + "@media (prefers-reduced-motion: reduce){.card{transition:none;animation:none}}";
    expect((await grade({ "p.html": page('<div class="card">c</div>', guarded) }, c)).passed).toBe(true);
  });
  it("reaches elements with Tab and requires a visible focus ring", async () => {
    const c = { type: "render", path: "p.html", viewports: [768], asserts: [{ kind: "focus-ring", selector: "a", minWidth: 2, minContrast: 3 }] };
    expect((await grade({ "p.html": page('<a href="#x">Link</a>', "a:focus{outline:none}") }, c)).passed).toBe(false);
    expect((await grade({ "p.html": page('<a href="#x">Link</a>', "a:focus{outline:none}a:focus-visible{outline:3px solid #1a56db;outline-offset:2px}") }, c)).passed).toBe(true);
  });
  it("scripts a modal: open, Escape, focus back on the trigger", async () => {
    const html = (esc: boolean) => page(`<button id="open">Open</button><div id="m" role="dialog" hidden><button id="x">Close</button></div>
<script>const m=document.getElementById('m'),o=document.getElementById('open');
o.onclick=()=>{m.hidden=false;document.getElementById('x').focus()};
${esc ? "document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!m.hidden){m.hidden=true;o.focus()}});" : ""}</script>`);
    const c = { type: "behaviour", path: "p.html", viewports: [390], steps: [
      { do: "click", selector: "#open" }, { expect: { kind: "visible", selector: "#m" } }, { expect: { kind: "focused", selector: "#m *" } },
      { do: "press", key: "Escape" }, { expect: { kind: "hidden", selector: "#m" } }, { expect: { kind: "focused", selector: "#open" } },
    ] };
    expect((await grade({ "p.html": html(false) }, c)).passed).toBe(false);
    expect((await grade({ "p.html": html(true) }, c)).passed).toBe(true);
  });
  it("tells isometric edges from a flat drawing, and checks fluid scaling across viewports", async () => {
    const iso = '<svg id="d" width="200" height="200"><polygon points="100,20 169.3,60 100,100 30.7,60"/><polygon points="30.7,60 100,100 100,180 30.7,140"/><polygon points="100,100 169.3,60 169.3,140 100,180"/></svg>';
    const flat = '<svg id="d" width="200" height="200"><rect x="20" y="20" width="100" height="60"/><rect x="40" y="90" width="120" height="80"/><rect x="10" y="10" width="30" height="30"/></svg>';
    const c = { type: "render", path: "p.html", viewports: [390], asserts: [{ kind: "iso-edges", selector: "#d", minShare: 0.8 }] };
    expect((await grade({ "p.html": page(iso) }, c)).passed).toBe(true);
    expect((await grade({ "p.html": page(flat) }, c)).passed).toBe(false);
    const fluid = { type: "render", path: "p.html", viewports: [390, 1440], asserts: [{ kind: "scales", selector: "h1", property: "font-size", minRatio: 1.3 }] };
    expect((await grade({ "p.html": page("<h1>Hi</h1>", "h1{font-size:32px}") }, fluid)).passed).toBe(false);
    expect((await grade({ "p.html": page("<h1>Hi</h1>", "h1{font-size:clamp(1.75rem,1rem + 3vw,3.5rem)}") }, fluid)).passed).toBe(true);
  });
});
