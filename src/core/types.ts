export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type ScanStatus = "pass" | "warn" | "fail";
export type FindingCategory =
  | "injection" | "exfiltration" | "remote_exec" | "persistence" | "destructive"
  | "privilege" | "obfuscation" | "secrets" | "supply_chain" | "coverage";

export interface BundleFile {
  path: string;
  size: number;
  sha256: string;
  /** null when the file is binary or too large to be read as text. */
  content: string | null;
  binary: boolean;
  oversize: boolean;
  symlink?: string;
  /** What the first bytes say the file really is, whatever its name claims. */
  magic?: "zip" | "elf" | "pe" | "macho";
  /** Text recovered from inside an archive or from bytecode. Scanned, never written to disk. */
  inner?: { path: string; content: string }[];
}

export interface SkillSource {
  kind: "upload" | "github";
  url?: string;
  owner?: string;
  repo?: string;
  ref?: string;
  commit?: string;
  path?: string;
}

export interface SkillBundle {
  name: string;
  description: string;
  author: string | null;
  frontmatter: Record<string, unknown>;
  frontmatterError: string | null;
  skillPath: string;
  files: BundleFile[];
  /** Hash over every path and file hash. Each report is bound to exactly this value. */
  hash: string;
  source: SkillSource;
}

export interface Finding {
  rule: string;
  title: string;
  severity: Severity;
  category: FindingCategory;
  file: string;
  line: number | null;
  excerpt: string | null;
  why: string;
  fix: string;
  /** Set when the severity was lowered because the match sits in a code sample. */
  downgraded?: boolean;
  /** Set when the match came from a decoded base64 payload. */
  decoded?: boolean;
  /** Set when statistics or the reviewer jury lowered a heuristic finding. */
  softened?: boolean;
}

export interface Permissions {
  declaredTools: string[];
  inferredTools: string[];
  hosts: string[];
  envVars: string[];
  binaries: string[];
  scripts: string[];
  hasHooks: boolean;
  hasMcp: boolean;
}

export interface ScanResult {
  engine: string;
  status: ScanStatus;
  counts: Record<Severity, number>;
  findings: Finding[];
  permissions: Permissions;
  coverage: { scanned: number; total: number; skipped: string[] };
  /** Code blocks and scripts analysed by the deep engine. */
  codeUnits?: number;
  dependencies?: number;
  osv?: "checked" | "skipped" | "failed";
  riskScore?: number;
  capabilities?: string[];
  artifacts?: string[];
  llm?: { status: "done" | "failed" | "refused"; verdict: "malicious" | "benign" | "none"; flagged: string[]; fallback?: string; partial?: boolean };
  detonation?: { ran: number; sandbox: string };
}

export type EffectVerdict = "improves" | "harms" | "no_effect" | "inconclusive";
export type CompatStatus = "stable" | "unstable" | "broken" | "not_measured";

export interface ModelEffect {
  model: string;
  verdict: EffectVerdict;
  /** Percentage points, with-skill minus baseline. */
  deltaPp: number;
  ciLowPp: number;
  ciHighPp: number;
  baselineRate: number;
  skillRate: number;
  controlDeltaPp: number | null;
  activationRate: number;
  tasks: number;
  trials: number;
  erroredTrials: number;
  discriminativeTasks: number;
  tokensBaseline: number;
  tokensSkill: number;
  notes: string[];
  /**
   * Share of target runs whose process checks held (tdd_order: tests written first, seen failing, then
   * passing), on the tasks that have them. Reported beside pass rates, never part of them or the verdict.
   */
  process?: { tasks: number; baselineRate: number; skillRate: number };
}

/** One trial as it ran, for reading a run afterwards. Stored apart from the report, never published. */
export interface TrialRecord {
  model: string;
  taskId: string;
  arm: "baseline" | "skill";
  rep: number;
  passed: boolean;
  errored: boolean;
  stop: string;
  tokens: number;
  error?: string;
  failures?: string[];
  /** Whether the process checks held; absent when the task has none. */
  process?: boolean;
  processFailures?: string[];
  actions?: import("./eval/actions").Action[];
}

export interface TrialExample {
  taskId: string;
  model: string;
  kind: "helped" | "hurt";
  prompt: string;
  baselineRate: number;
  skillRate: number;
}

export interface EvalResult {
  suiteId: string;
  suiteOrigin: "human" | "generated";
  suiteReviewed: boolean;
  reps: number;
  sandbox: string;
  complete: boolean;
  stoppedReason: string | null;
  effects: ModelEffect[];
  examples: TrialExample[];
  tokensUsed: number;
  /** What the run cost in US dollars at list prices. Older runs do not have it. */
  costUsd?: number;
  /** What was actually measured, so a reader can judge the tasks. Older runs do not have it. */
  tasks?: { id: string; kind: "target" | "control"; prompt: string }[];
  /** Optional model judgement of screenshots, only when the operator turned it on. Never part of the verdict. */
  visual?: { judge: string; note: string; trials: number; tokens: number; byModel: { model: string; baseline: Record<string, number>; skill: Record<string, number> }[] };
  /** Every trial with its action log. Only on a fresh result: saveEval moves them to their own table. */
  trials?: TrialRecord[];
}

export interface AuditNote {
  model: string;
  clarity: number;
  summary: string;
  contradictions: string[];
  weakSpots: string[];
}

export type Recommendation = "use" | "caution" | "avoid" | "unmeasured";

export interface CompatRow {
  model: string;
  status: CompatStatus;
  detail: string;
}

export interface Report {
  bundleHash: string;
  generatedAt: string;
  recommendation: Recommendation;
  reasons: string[];
  security: ScanResult;
  effect: EvalResult | null;
  compatibility: { overall: CompatStatus; rows: CompatRow[]; permissions: Permissions };
  audit: AuditNote[];
}
