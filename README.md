# Akula

Checks AI skills (SKILL.md and related files): security, measured effect by model, compatibility, an overall recommendation, and a catalog.

## Getting started

```bash
npm install
npm run seed   # fill the catalog with real public skills
npm run up     # site at http://localhost:3000 and the worker
```

Scanning works immediately and needs no API keys.

## Real effect measurements

1. Fill in the keys in `.env` (see `.env.example`).
2. Start Docker and build the sandbox image: `docker build -t akula-sandbox:1 sandbox`.
3. Check readiness: `npm run cli -- doctor`.
4. Start a run: `npm run cli -- eval <slug> 3`.

Every run costs money. `AKULA_TOKEN_BUDGET` sets the limit, and starting a run over HTTP is protected by the `AKULA_ADMIN_TOKEN` token.

Without your own task suite, Akula generates one itself, but such a report will not receive the "Use" recommendation. To supply your own suite: `npm run cli -- suite <slug> tasks.json`.

## Commands

| Command | What it does |
|---|---|
| `npm run cli -- add <url>` | Check a repository and add it to the catalog |
| `npm run cli -- publish <slug>` | Show the report in the catalog |
| `npm run cli -- unpublish <slug>` | Remove from the catalog |
| `npm test` | Run the tests |

## Structure

- `src/core/ingest`: receives bundles from GitHub and uploads, in memory, with limits.
- `src/core/scan`: static scanner and permissions.
- `src/core/eval`: agent, sandboxes, tasks, statistics.
- `src/core/report.ts`: recommendation rules.
- `src/db`, `src/worker`: SQLite, a job queue with leases, the worker.
- `src/app`: the site and API.

How the metrics are calculated and what their limitations are is described on the `/methodology` page.
