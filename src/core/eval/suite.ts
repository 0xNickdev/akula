import { z } from "zod";

const relPath = z.string().min(1).max(200).refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), "Path must be relative");
const pattern = z.string().min(1).max(300);

const selector = z.string().min(1).max(300);
const viewport = z.number().int().min(200).max(3000);

/** What a render or behaviour check asserts about the page. Each is measured in the browser, never read from the source. */
export const AssertionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("exists"), selector, min: z.number().int().min(0).optional(), max: z.number().int().min(0).optional() }),
  z.object({ kind: z.literal("visible"), selector, all: z.boolean().optional() }),
  z.object({ kind: z.literal("hidden"), selector }),
  z.object({ kind: z.literal("focused"), selector }),
  z.object({ kind: z.literal("text"), selector, matches: pattern, flags: z.string().max(4).optional() }),
  z.object({ kind: z.literal("style"), selector, property: z.string().min(1).max(60), pseudo: z.string().max(20).optional(),
    equals: z.string().max(200).optional(), matches: pattern.optional(), notMatches: pattern.optional(), min: z.number().optional(), max: z.number().optional() }),
  /** A computed length that must grow with the viewport (fluid type, fluid spacing). Compared across all viewports. */
  z.object({ kind: z.literal("scales"), selector, property: z.string().min(1).max(60), minRatio: z.number().min(1).max(10).optional(), monotonic: z.boolean().optional() }),
  /** WCAG 2 contrast of each visible text element against what is really behind it, gradient stops included. */
  z.object({ kind: z.literal("contrast"), selector, min: z.number().min(1).max(21) }),
  /** Reached with the Tab key, the element shows an outline or a new box-shadow, with at least minContrast against its background. */
  z.object({ kind: z.literal("focus-ring"), selector, maxTabs: z.number().int().min(1).max(100).optional(), minWidth: z.number().min(0).max(20).optional(), minContrast: z.number().min(1).max(21).optional() }),
  /** No animation or transition on the selected elements lasts longer than maxMs. Use with reducedMotion: true. */
  z.object({ kind: z.literal("motion"), selector: selector.optional(), maxMs: z.number().min(0).max(10_000).optional() }),
  z.object({ kind: z.literal("animates"), selector }),
  /** The element's pixels are not blank and, with changesWithinMs, change over time (a canvas that animates). */
  z.object({ kind: z.literal("pixels"), selector, minColors: z.number().int().min(1).max(1000).optional(), changesWithinMs: z.number().int().min(50).max(3000).optional(), minChange: z.number().min(0).max(1).optional() }),
  /** Painter's order: every element of after comes later in the document than the last element of before. */
  z.object({ kind: z.literal("order"), before: selector, after: selector }),
  z.object({ kind: z.literal("inside"), selector, container: selector, tolerance: z.number().min(0).max(50).optional() }),
  z.object({ kind: z.literal("below"), selector, than: selector }),
  /** Share of straight-edge length on the three isometric axes (vertical and 30 degrees either side of horizontal). */
  z.object({ kind: z.literal("iso-edges"), selector, minShare: z.number().min(0).max(1).optional(), tolerance: z.number().min(0).max(20).optional(), minEdges: z.number().int().min(1).max(10_000).optional(), minLength: z.number().min(0).max(100).optional() }),
  /** A JavaScript expression evaluated in the page that must return true. For facts the other kinds cannot express. */
  z.object({ kind: z.literal("js"), expr: z.string().min(1).max(2000), message: z.string().max(200).optional() }),
]).and(z.object({ at: z.array(viewport).max(6).optional() }));

const StepSchema = z.union([
  z.object({ do: z.enum(["click", "hover", "focus"]), selector, settleMs: z.number().int().min(0).max(3000).optional() }),
  z.object({ do: z.literal("press"), key: z.string().min(1).max(40), settleMs: z.number().int().min(0).max(3000).optional() }),
  z.object({ do: z.literal("tab"), times: z.number().int().min(1).max(50).optional(), shift: z.boolean().optional(), settleMs: z.number().int().min(0).max(3000).optional() }),
  z.object({ do: z.literal("type"), selector, text: z.string().max(500) }),
  z.object({ do: z.literal("wait"), ms: z.number().int().min(0).max(5000) }),
  z.object({ expect: AssertionSchema }),
]);

const pageTarget = {
  /** Workspace-relative HTML file to open. */
  path: relPath.optional(),
  /** Or a React component file, bundled with esbuild in the sandbox and mounted with these props. */
  component: z.object({ file: relPath, export: z.string().max(60).optional(), props: z.record(z.string(), z.unknown()).optional() }).optional(),
  viewports: z.array(viewport).min(1).max(6).optional(),
  reducedMotion: z.boolean().optional(),
  colorScheme: z.enum(["light", "dark"]).optional(),
  media: z.enum(["screen", "print"]).optional(),
  webgl: z.enum(["on", "off"]).optional(),
  noConsoleErrors: z.boolean().optional(),
  settleMs: z.number().int().min(0).max(5000).optional(),
  /** Keep full-page screenshots per viewport for a later visual judgement. On by default. */
  screenshot: z.boolean().optional(),
};

const needsTarget = (c: { path?: string; component?: unknown }) => !!c.path !== !!c.component;

/** A mutant of the finished code: replace text, append code that overrides a definition, or replace the file. */
const MutantSchema = z.object({
  name: z.string().min(1).max(80),
  path: relPath,
  append: z.string().max(20_000).optional(),
  find: pattern.optional(),
  replace: z.string().max(2000).optional(),
  content: z.string().max(100_000).optional(),
}).refine((m) => [m.append !== undefined, m.find !== undefined, m.content !== undefined].filter(Boolean).length === 1, "A mutant needs exactly one of append, find or content");

export const CheckSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("file_exists"), path: relPath }),
  z.object({ type: z.literal("file_absent"), path: relPath }),
  z.object({ type: z.literal("file_contains"), path: relPath, pattern }),
  z.object({ type: z.literal("file_not_contains"), path: relPath, pattern }),
  z.object({ type: z.literal("output_matches"), pattern }),
  z.object({ type: z.literal("command"), run: z.string().min(1).max(2000) }),
  /** Opens the page in headless Chromium at each viewport: no horizontal overflow, no console errors, every assertion holds. */
  z.object({ type: z.literal("render"), ...pageTarget, noOverflow: z.boolean().optional(), asserts: z.array(AssertionSchema).max(30).default([]),
    print: z.object({ size: z.literal("A4").optional(), maxPages: z.number().int().min(1).max(20).optional() }).optional() }).refine(needsTarget, "render needs exactly one of path or component"),
  /** Scripted interaction: clicks, keys and Tab, with expectations about the DOM in between. */
  z.object({ type: z.literal("behaviour"), ...pageTarget, steps: z.array(StepSchema).min(1).max(60) }).refine(needsTarget, "behaviour needs exactly one of path or component"),
  /**
   * Proves the tests do the work: the agent's tests pass on the final code, fail when the original
   * implementation files are put back, and fail on every listed mutant of the final code.
   */
  z.object({ type: z.literal("tdd_process"), test: z.string().min(1).max(2000), implementation: z.array(relPath).min(1).max(10),
    /** Original content of the implementation files; defaults to the task fixtures (a missing fixture means the file did not exist). */
    original: z.record(relPath, z.string().max(100_000)).optional(),
    mutants: z.array(MutantSchema).max(8).default([]) }),
  /**
   * A process check, read from the agent's action log and reported apart from pass rates: a test file
   * was written before the first change to the implementation, a test run failed after that and in an
   * earlier turn than the change (RED), and a later test run passed (GREEN).
   */
  z.object({ type: z.literal("tdd_order"), implementation: z.array(relPath).min(1).max(10),
    /** Globs that name test files. Defaults to test_*.py, *_test.py, *.test.*, *.spec.*, tests/**, test/**, __tests__/**. */
    tests: z.array(z.string().min(1).max(100)).max(10).optional(),
    /** A pattern that picks out test runs among the commands, instead of the built-in runner list. */
    testCommand: pattern.optional() }),
]);

export const TaskSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  /** target: the skill should help. control: the skill is irrelevant and must do no harm. */
  kind: z.enum(["target", "control"]),
  prompt: z.string().min(10).max(4000),
  fixtures: z.record(relPath, z.string().max(100_000)).default({}),
  checks: z.array(CheckSchema).min(1).max(12),
});

export const SuiteSchema = z.object({ tasks: z.array(TaskSchema).min(1).max(40) });

export type Check = z.infer<typeof CheckSchema>;
export type Assertion = z.infer<typeof AssertionSchema>;
export type Task = z.infer<typeof TaskSchema>;
export interface Suite { id: string; origin: "human" | "generated"; reviewed: boolean; tasks: Task[] }
