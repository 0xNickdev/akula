import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, source_key TEXT UNIQUE,
  name TEXT NOT NULL, description TEXT NOT NULL, author TEXT, source_url TEXT,
  published INTEGER NOT NULL DEFAULT 0, latest_version_id INTEGER,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY, skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  bundle_hash TEXT NOT NULL, commit_sha TEXT, bundle TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (skill_id, bundle_hash)
);
CREATE TABLE IF NOT EXISTS scans (
  version_id INTEGER PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
  engine TEXT NOT NULL, status TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS suites (
  id TEXT PRIMARY KEY, skill_id INTEGER NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  origin TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0, tasks TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS eval_runs (
  id INTEGER PRIMARY KEY, version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  suite_id TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS eval_trials (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  model TEXT NOT NULL, task_id TEXT NOT NULL, arm TEXT NOT NULL, rep INTEGER NOT NULL,
  passed INTEGER NOT NULL, errored INTEGER NOT NULL, process INTEGER, trial TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS eval_trials_run ON eval_trials (run_id, task_id);
CREATE TABLE IF NOT EXISTS audits (
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  model TEXT NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (version_id, model)
);
CREATE TABLE IF NOT EXISTS reports (
  version_id INTEGER PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
  recommendation TEXT NOT NULL, report TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER, progress TEXT, result TEXT, error TEXT, client TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS measurements (
  id TEXT PRIMARY KEY, bundle_hash TEXT NOT NULL UNIQUE, version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  client TEXT, status TEXT NOT NULL DEFAULT 'queued', progress TEXT, error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS measurements_queue ON measurements (status, created_at);
CREATE INDEX IF NOT EXISTS measurements_client ON measurements (client, created_at);
CREATE INDEX IF NOT EXISTS jobs_queue ON jobs (status, created_at);
CREATE INDEX IF NOT EXISTS jobs_client ON jobs (client, created_at);
CREATE INDEX IF NOT EXISTS skills_catalog ON skills (published, updated_at);
`;

const g = globalThis as unknown as { __akulaDb?: Database.Database };

export function openDb(path = process.env.AKULA_DB || "data/akula.db"): Database.Database {
  if (path !== ":memory:") mkdirSync(dirname(resolve(/*turbopackIgnore: true*/ path)), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  return db;
}

export function db(): Database.Database {
  return (g.__akulaDb ??= openDb());
}
