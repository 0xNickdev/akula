import { randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { AuditNote, EvalResult, Recommendation, Report, ScanResult, SkillBundle, TrialRecord } from "@/core/types";
import { buildReport } from "@/core/report";
import type { Suite, Task } from "@/core/eval/suite";

const now = () => new Date().toISOString();

export interface SkillRow {
  id: number; slug: string; name: string; description: string; author: string | null;
  source_url: string | null; published: number; latest_version_id: number | null; updated_at: string;
}
export interface CatalogRow extends SkillRow { recommendation: Recommendation | null; report: string | null }

function sourceKey(b: SkillBundle): string {
  if (b.source.kind === "github") return `gh:${b.source.owner}/${b.source.repo}:${b.source.path ?? ""}`.toLowerCase();
  return `up:${b.hash}`;
}

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "skill";
}

/** Stores a skill version. A resubmitted bundle reuses its version, so reports stay bound to the hash. */
export function saveVersion(d: Database.Database, b: SkillBundle): { skillId: number; versionId: number; slug: string; isNew: boolean } {
  return d.transaction(() => {
    const key = sourceKey(b);
    let skill = d.prepare("SELECT id, slug FROM skills WHERE source_key = ?").get(key) as { id: number; slug: string } | undefined;
    if (!skill) {
      const slug = `${slugify(b.name)}-${randomBytes(12).toString("hex")}`;
      const r = d.prepare(`INSERT INTO skills (slug, source_key, name, description, author, source_url, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`)
        .run(slug, key, b.name, b.description, b.author, b.source.url ?? null, now(), now());
      skill = { id: Number(r.lastInsertRowid), slug };
    }
    const existing = d.prepare("SELECT id FROM versions WHERE skill_id = ? AND bundle_hash = ?").get(skill.id, b.hash) as { id: number } | undefined;
    const versionId = existing?.id ?? Number(d.prepare("INSERT INTO versions (skill_id, bundle_hash, commit_sha, bundle, created_at) VALUES (?,?,?,?,?)")
      .run(skill.id, b.hash, b.source.commit ?? null, JSON.stringify(b), now()).lastInsertRowid);
    d.prepare("UPDATE skills SET name=?, description=?, author=?, source_url=?, latest_version_id=?, updated_at=? WHERE id=?")
      .run(b.name, b.description, b.author, b.source.url ?? null, versionId, now(), skill.id);
    return { skillId: skill.id, versionId, slug: skill.slug, isNew: !existing };
  })();
}

export function saveScan(d: Database.Database, versionId: number, r: ScanResult) {
  d.prepare("INSERT OR REPLACE INTO scans (version_id, engine, status, result, created_at) VALUES (?,?,?,?,?)").run(versionId, r.engine, r.status, JSON.stringify(r), now());
}

/** Stores a run. Its trials, with their action logs, go to eval_trials: the result and the report stay small. */
export function saveEval(d: Database.Database, versionId: number, r: EvalResult): number {
  const { trials, ...result } = r;
  return d.transaction(() => {
    const runId = Number(d.prepare("INSERT INTO eval_runs (version_id, suite_id, result, created_at) VALUES (?,?,?,?)").run(versionId, r.suiteId, JSON.stringify(result), now()).lastInsertRowid);
    const add = d.prepare("INSERT INTO eval_trials (run_id, model, task_id, arm, rep, passed, errored, process, trial) VALUES (?,?,?,?,?,?,?,?,?)");
    for (const t of trials ?? []) add.run(runId, t.model, t.taskId, t.arm, t.rep, t.passed ? 1 : 0, t.errored ? 1 : 0, t.process === undefined ? null : t.process ? 1 : 0, JSON.stringify(t));
    return runId;
  })();
}

/** The trials of a version's newest run (or of one run), optionally for one task, in the order they were stored. */
export function trialsOf(d: Database.Database, versionId: number, o: { runId?: number; taskId?: string } = {}): { runId: number; trials: TrialRecord[] } | null {
  const run = (o.runId
    ? d.prepare("SELECT id FROM eval_runs WHERE id = ? AND version_id = ?").get(o.runId, versionId)
    : d.prepare("SELECT id FROM eval_runs WHERE version_id = ? ORDER BY id DESC LIMIT 1").get(versionId)) as { id: number } | undefined;
  if (!run) return null;
  const rows = (o.taskId
    ? d.prepare("SELECT trial FROM eval_trials WHERE run_id = ? AND task_id = ? ORDER BY id").all(run.id, o.taskId)
    : d.prepare("SELECT trial FROM eval_trials WHERE run_id = ? ORDER BY id").all(run.id)) as { trial: string }[];
  return { runId: run.id, trials: rows.map((r) => JSON.parse(r.trial) as TrialRecord) };
}

/** Stores a result measured elsewhere on every version with the same content. Returns how many were updated. */
export function importEval(d: Database.Database, bundleHash: string, r: EvalResult): number {
  const rows = d.prepare("SELECT id FROM versions WHERE bundle_hash = ?").all(bundleHash) as { id: number }[];
  for (const { id } of rows) {
    saveEval(d, id, r);
    refreshReport(d, id);
  }
  return rows.length;
}

export interface MeasuredSkill { slug: string; name: string; author: string | null; recommendation: Recommendation; bundleHash: string; effect: EvalResult }

/** Published skills with a measurement, newest evidence first. */
export function measuredSkills(d: Database.Database): MeasuredSkill[] {
  const rows = d.prepare(`SELECT s.slug, s.name, s.author, r.recommendation, r.report FROM skills s
    JOIN reports r ON r.version_id = s.latest_version_id WHERE s.published = 1 ORDER BY r.updated_at DESC`).all() as { slug: string; name: string; author: string | null; recommendation: Recommendation; report: string }[];
  return rows.flatMap((r) => {
    const report = JSON.parse(r.report) as Report;
    return report.effect ? [{ slug: r.slug, name: r.name, author: r.author, recommendation: r.recommendation, bundleHash: report.bundleHash, effect: report.effect }] : [];
  });
}

export function verdictByHash(d: Database.Database, hash: string) {
  const r = d.prepare(`SELECT s.slug, s.name, r.recommendation, sc.status FROM versions v JOIN skills s ON s.id = v.skill_id
    LEFT JOIN reports r ON r.version_id = v.id LEFT JOIN scans sc ON sc.version_id = v.id WHERE v.bundle_hash = ? ORDER BY v.id DESC LIMIT 1`).get(hash) as
    { slug: string; name: string; recommendation: Recommendation | null; status: string | null } | undefined;
  return r ? { slug: r.slug, name: r.name, recommendation: r.recommendation, scan: r.status, path: `/s/${r.slug}` } : null;
}

export function saveAudit(d: Database.Database, versionId: number, note: AuditNote) {
  d.prepare("INSERT OR REPLACE INTO audits (version_id, model, note, created_at) VALUES (?,?,?,?)").run(versionId, note.model, JSON.stringify(note), now());
}

export function saveSuite(d: Database.Database, skillId: number, s: Suite) {
  d.prepare("INSERT OR REPLACE INTO suites (id, skill_id, origin, reviewed, tasks, created_at) VALUES (?,?,?,?,?,?)").run(s.id, skillId, s.origin, s.reviewed ? 1 : 0, JSON.stringify(s.tasks), now());
}

export function latestSuite(d: Database.Database, skillId: number): Suite | null {
  const r = d.prepare("SELECT * FROM suites WHERE skill_id = ? ORDER BY reviewed DESC, origin = 'human' DESC, created_at DESC LIMIT 1").get(skillId) as
    { id: string; origin: Suite["origin"]; reviewed: number; tasks: string } | undefined;
  return r ? { id: r.id, origin: r.origin, reviewed: !!r.reviewed, tasks: JSON.parse(r.tasks) as Task[] } : null;
}

/** Rebuilds the report from stored evidence. An eval counts only for the exact version it ran on. */
export function refreshReport(d: Database.Database, versionId: number): Report {
  const v = d.prepare("SELECT bundle_hash FROM versions WHERE id = ?").get(versionId) as { bundle_hash: string };
  const scan = d.prepare("SELECT result FROM scans WHERE version_id = ?").get(versionId) as { result: string } | undefined;
  if (!scan) throw new Error("No scan result");
  // A run broken by provider failures measured nothing, so the report shows the newest usable one or none.
  const runs = d.prepare("SELECT result FROM eval_runs WHERE version_id = ? ORDER BY id DESC").all(versionId) as { result: string }[];
  const ev = runs.find((r) => usableEval(JSON.parse(r.result) as EvalResult));
  const notes = (d.prepare("SELECT note FROM audits WHERE version_id = ?").all(versionId) as { note: string }[]).map((r) => JSON.parse(r.note) as AuditNote);
  const report = buildReport(v.bundle_hash, JSON.parse(scan.result) as ScanResult, ev ? (JSON.parse(ev.result) as EvalResult) : null, notes);
  d.prepare("INSERT OR REPLACE INTO reports (version_id, recommendation, report, updated_at) VALUES (?,?,?,?)").run(versionId, report.recommendation, JSON.stringify(report), now());
  return report;
}

export function bundleOf(d: Database.Database, versionId: number): SkillBundle {
  const r = d.prepare("SELECT bundle FROM versions WHERE id = ?").get(versionId) as { bundle: string };
  return JSON.parse(r.bundle) as SkillBundle;
}

export interface CatalogQuery { q?: string; rec?: string; sort?: string; limit?: number }

export function listCatalog(d: Database.Database, query: CatalogQuery = {}): CatalogRow[] {
  const where = ["s.published = 1"];
  const args: unknown[] = [];
  if (query.q) {
    where.push("(s.name LIKE ? ESCAPE '\\' OR s.description LIKE ? ESCAPE '\\' OR s.author LIKE ? ESCAPE '\\')");
    const like = `%${query.q.replace(/[\\%_]/g, "\\$&")}%`;
    args.push(like, like, like);
  }
  if (query.rec) { where.push("r.recommendation = ?"); args.push(query.rec); }
  // Evidence first: proven verdicts and warnings lead, unmeasured skills follow.
  const rank = "CASE r.recommendation WHEN 'use' THEN 0 WHEN 'avoid' THEN 1 WHEN 'caution' THEN 2 ELSE 3 END";
  const order = query.sort === "name" ? "s.name COLLATE NOCASE" : `${rank}, s.name COLLATE NOCASE`;
  return d.prepare(`SELECT s.*, r.recommendation, r.report FROM skills s
    LEFT JOIN reports r ON r.version_id = s.latest_version_id
    WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ?`).all(...args, query.limit ?? 200) as CatalogRow[];
}

export function catalogCounts(d: Database.Database): Record<string, number> {
  const rows = d.prepare(`SELECT COALESCE(r.recommendation,'none') rec, COUNT(*) n FROM skills s
    LEFT JOIN reports r ON r.version_id = s.latest_version_id WHERE s.published = 1 GROUP BY 1`).all() as { rec: string; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.rec, r.n]));
}

export function getSkill(d: Database.Database, slug: string): (CatalogRow & { bundle_hash: string | null; commit_sha: string | null }) | null {
  return (d.prepare(`SELECT s.*, r.recommendation, r.report, v.bundle_hash, v.commit_sha FROM skills s
    LEFT JOIN reports r ON r.version_id = s.latest_version_id
    LEFT JOIN versions v ON v.id = s.latest_version_id WHERE s.slug = ?`).get(slug) as never) ?? null;
}

export function setPublished(d: Database.Database, slug: string, on: boolean): boolean {
  return d.prepare("UPDATE skills SET published = ? WHERE slug = ?").run(on ? 1 : 0, slug).changes > 0;
}

// Job queue. A lease lets another worker pick the job up if this one dies.
/* ---------- Effect measurements ----------
 * The site queues them; the eval host, which has the sandbox, claims one at a time over the admin API.
 * One measurement per bundle hash: the same content is never paid for twice. */
export interface Measurement { id: string; bundle_hash: string; version_id: number; client: string | null; status: "queued" | "running" | "done" | "failed"; progress: string | null; error: string | null; attempts: number; created_at: string; updated_at: string }
export type MeasureRequest = "queued" | "already" | "copied" | "limit" | "skipped_unsafe" | "off";
const MEASURE_LEASE_MS = 3 * 3600_000;
const MEASURE_ATTEMPTS = 2;

/** A finished run where at least one model ran cleanly. A run broken by provider failures measured nothing. */
export const usableEval = (r: EvalResult) => r.complete && r.effects.some((e) => e.trials > 0 && e.erroredTrials / e.trials <= 0.2);

/** Copies a usable measurement of identical content to this version, if one exists anywhere. */
function copyKnownEval(d: Database.Database, versionId: number, bundleHash: string): boolean {
  const rows = d.prepare(`SELECT e.result FROM eval_runs e JOIN versions v ON v.id = e.version_id WHERE v.bundle_hash = ? ORDER BY e.id DESC`).all(bundleHash) as { result: string }[];
  const done = rows.map((r) => JSON.parse(r.result) as EvalResult).find(usableEval);
  if (!done) return false;
  const latest = d.prepare("SELECT result FROM eval_runs WHERE version_id = ? ORDER BY id DESC LIMIT 1").get(versionId) as { result: string } | undefined;
  if (!latest || !usableEval(JSON.parse(latest.result) as EvalResult)) { saveEval(d, versionId, done); refreshReport(d, versionId); }
  publishMeasured(d, bundleHash);
  return true;
}

export function requestMeasurement(d: Database.Database, versionId: number, client: string | null, perDay: number): MeasureRequest {
  return d.transaction((): MeasureRequest => {
    const v = d.prepare("SELECT bundle_hash FROM versions WHERE id = ?").get(versionId) as { bundle_hash: string };
    if (copyKnownEval(d, versionId, v.bundle_hash)) return "copied";
    const existing = d.prepare("SELECT id, status, updated_at FROM measurements WHERE bundle_hash = ?").get(v.bundle_hash) as { id: string; status: string; updated_at: string } | undefined;
    // A failed measurement may be asked for again after an hour; it counts against the visitor's daily limit.
    // A "done" measurement without a usable result (every model failed) is measured again at once.
    const retry = (existing?.status === "failed" && Date.parse(existing.updated_at) < Date.now() - 3600_000) || existing?.status === "done";
    if (existing && !retry) return "already";
    // A skill that failed the security check is never run: it would execute an attack, and the verdict is already Do not use.
    const scan = d.prepare("SELECT status FROM scans WHERE version_id = ?").get(versionId) as { status: string } | undefined;
    if (scan?.status === "fail") return "skipped_unsafe";
    if (client) {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const n = (d.prepare("SELECT COUNT(*) n FROM measurements WHERE client = ? AND created_at > ?").get(client, since) as { n: number }).n;
      if (n >= perDay) return "limit";
    }
    if (existing) d.prepare("UPDATE measurements SET status='queued', client=?, attempts=0, progress=NULL, error=NULL, lease_until=NULL, created_at=?, updated_at=? WHERE id=?").run(client, now(), now(), existing.id);
    else d.prepare("INSERT INTO measurements (id, bundle_hash, version_id, client, created_at, updated_at) VALUES (?,?,?,?,?,?)").run(randomUUID(), v.bundle_hash, versionId, client, now(), now());
    return "queued";
  })();
}

/**
 * Queues every skill visitors submitted that has no usable measurement yet. Visitor limits do not apply.
 * Catalog skills are left out: they would spend the monthly budget ahead of visitors.
 */
export function queueUnmeasured(d: Database.Database): number {
  const rows = d.prepare("SELECT s.latest_version_id v FROM skills s WHERE s.latest_version_id IS NOT NULL AND s.published = 0").all() as { v: number }[];
  return rows.filter(({ v }) => requestMeasurement(d, v, null, Infinity) === "queued").length;
}

/** Drops every waiting or running measurement. Finished ones stay, so cached results keep working. */
export function clearMeasurementQueue(d: Database.Database): number {
  return d.prepare("DELETE FROM measurements WHERE status IN ('queued', 'running')").run().changes;
}

/** The eval host calls this when it starts: anything still marked running was cut off by a restart, so it goes back first in line. */
export function releaseRunningMeasurements(d: Database.Database): number {
  return d.prepare("UPDATE measurements SET status='queued', progress=NULL, lease_until=NULL, updated_at=? WHERE status='running'").run(now()).changes;
}

export function claimMeasurement(d: Database.Database): (Measurement & { bundle: SkillBundle; name: string }) | null {
  return d.transaction(() => {
    const t = Date.now();
    d.prepare(`UPDATE measurements SET status='failed', error='The measurement stopped responding', lease_until=NULL, updated_at=? WHERE status='running' AND lease_until < ? AND attempts >= ?`).run(now(), t, MEASURE_ATTEMPTS);
    const m = d.prepare(`SELECT * FROM measurements WHERE status='queued' OR (status='running' AND lease_until < ?) ORDER BY created_at LIMIT 1`).get(t) as Measurement | undefined;
    if (!m) return null;
    d.prepare("UPDATE measurements SET status='running', attempts=attempts+1, lease_until=?, progress='Starting', updated_at=? WHERE id=?").run(t + MEASURE_LEASE_MS, now(), m.id);
    const row = d.prepare("SELECT v.bundle, s.name FROM versions v JOIN skills s ON s.id = v.skill_id WHERE v.id = ?").get(m.version_id) as { bundle: string; name: string };
    return { ...m, status: "running" as const, attempts: m.attempts + 1, bundle: JSON.parse(row.bundle) as SkillBundle, name: row.name };
  })();
}

export function updateMeasurement(d: Database.Database, id: string, u: { progress?: string; error?: string }): boolean {
  const r = u.error !== undefined
    ? d.prepare("UPDATE measurements SET status='failed', error=?, lease_until=NULL, updated_at=? WHERE id=? AND status='running'").run(u.error.slice(0, 300), now(), id)
    : d.prepare("UPDATE measurements SET progress=?, lease_until=?, updated_at=? WHERE id=? AND status='running'").run((u.progress ?? "").slice(0, 120), Date.now() + MEASURE_LEASE_MS, now(), id);
  return r.changes > 0;
}

/** Returns true when the result answered a queued measurement, as opposed to a manual import. */
export function finishMeasurement(d: Database.Database, bundleHash: string): boolean {
  return d.prepare("UPDATE measurements SET status='done', progress=NULL, lease_until=NULL, updated_at=? WHERE bundle_hash=?").run(now(), bundleHash).changes > 0;
}

/**
 * A measured skill from a public GitHub repository joins the catalog, so the next visitor finds it already checked.
 * Pasted or uploaded content may be private and stays on its unlisted link.
 */
export function publishMeasured(d: Database.Database, bundleHash: string): number {
  return d.prepare(`UPDATE skills SET published = 1, updated_at = ? WHERE published = 0 AND source_key LIKE 'gh:%'
    AND latest_version_id IN (SELECT id FROM versions WHERE bundle_hash = ?)`).run(now(), bundleHash).changes;
}

export function measurementOf(d: Database.Database, bundleHash: string): (Measurement & { ahead: number }) | null {
  const m = d.prepare("SELECT * FROM measurements WHERE bundle_hash = ?").get(bundleHash) as Measurement | undefined;
  if (!m) return null;
  const ahead = m.status === "queued" ? (d.prepare("SELECT COUNT(*) n FROM measurements WHERE status IN ('queued','running') AND created_at < ?").get(m.created_at) as { n: number }).n : 0;
  return { ...m, ahead };
}

export interface Job { id: string; type: string; payload: string; status: string; attempts: number; client?: string | null; progress: string | null; result: string | null; error: string | null }

const LEASE_MS: Record<string, number> = { ingest: 5 * 60_000, eval: 6 * 3600_000, audit: 10 * 60_000 };
const MAX_ATTEMPTS = 3;

export function enqueue(d: Database.Database, type: string, payload: unknown, client: string | null = null): string {
  const id = randomUUID();
  d.prepare("INSERT INTO jobs (id, type, payload, client, created_at, updated_at) VALUES (?,?,?,?,?,?)").run(id, type, JSON.stringify(payload), client, now(), now());
  return id;
}

export function claimJob(d: Database.Database): Job | null {
  return d.transaction(() => {
    const t = Date.now();
    d.prepare(`UPDATE jobs SET status='failed', error='Maximum attempts exceeded', updated_at=? WHERE status='running' AND lease_until < ? AND attempts >= ?`).run(now(), t, MAX_ATTEMPTS);
    const job = d.prepare(`SELECT * FROM jobs WHERE status='queued' OR (status='running' AND lease_until < ?) ORDER BY created_at LIMIT 1`).get(t) as Job | undefined;
    if (!job) return null;
    d.prepare("UPDATE jobs SET status='running', attempts=attempts+1, lease_until=?, updated_at=? WHERE id=?").run(t + (LEASE_MS[job.type] ?? 600_000), now(), job.id);
    return { ...job, status: "running", attempts: job.attempts + 1 };
  })();
}

export function finishJob(d: Database.Database, id: string, result: unknown) {
  d.prepare("UPDATE jobs SET status='done', result=?, lease_until=NULL, updated_at=? WHERE id=?").run(JSON.stringify(result), now(), id);
}
export function failJob(d: Database.Database, id: string, error: string) {
  d.prepare("UPDATE jobs SET status='failed', error=?, lease_until=NULL, updated_at=? WHERE id=?").run(error.slice(0, 500), now(), id);
}
export function jobProgress(d: Database.Database, id: string, progress: string) {
  d.prepare("UPDATE jobs SET progress=?, updated_at=? WHERE id=?").run(progress, now(), id);
}
export function getJob(d: Database.Database, id: string): Job | null {
  return (d.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Job | undefined) ?? null;
}
export function recentByClient(d: Database.Database, client: string, sinceMs: number): number {
  const since = new Date(Date.now() - sinceMs).toISOString();
  return (d.prepare("SELECT COUNT(*) n FROM jobs WHERE client = ? AND created_at > ?").get(client, since) as { n: number }).n;
}
