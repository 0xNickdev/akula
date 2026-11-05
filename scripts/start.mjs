// Production entry: the site and the worker share one container and one data volume.
// If either process dies, the container exits and the platform restarts it.
import { spawn, spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const path = process.env.AKULA_DB || "data/akula.db";
mkdirSync(dirname(path), { recursive: true });

function isEmpty() {
  const db = new Database(path);
  try {
    const t = db.prepare("SELECT name FROM sqlite_master WHERE name = 'skills'").get();
    return !t || db.prepare("SELECT COUNT(*) n FROM skills").get().n === 0;
  } finally {
    db.close();
  }
}

if (isEmpty()) {
  console.log("[akula] empty database, seeding the catalog");
  spawnSync("npx", ["tsx", "src/cli/main.ts", "seed"], { stdio: "inherit" });
}

const port = process.env.PORT || "3000";
const procs = [
  spawn("npx", ["next", "start", "-H", "0.0.0.0", "-p", port], { stdio: "inherit" }),
  spawn("npx", ["tsx", "src/worker/main.ts"], { stdio: "inherit" }),
];
// Reports follow the current scanner. This runs beside the site and never blocks it.
spawn("npx", ["tsx", "src/cli/main.ts", "rescan"], { stdio: "inherit" });

const stop = (code) => { procs.forEach((p) => p.kill("SIGTERM")); process.exit(code); };
procs.forEach((p) => p.on("exit", (code) => stop(code ?? 1)));
process.on("SIGTERM", () => stop(0));
