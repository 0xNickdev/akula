<div align="center">

<img src="src/app/icon.svg" width="72" alt="Akula">

# Akula

**Skills proven by evidence, not by stars.**

Akula checks AI agent skills (`SKILL.md` and every file bundled with it): a security scan, the measured effect on each model, compatibility, and one recommendation you can act on.

[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](tsconfig.json)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](package.json)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](package.json)
[![Node](https://img.shields.io/badge/Node-%E2%89%A522-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)
[![SQLite](https://img.shields.io/badge/SQLite-queue%20%2B%20store-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](src/db)
[![Docker](https://img.shields.io/badge/Docker-sandboxed%20runs-2496ED?style=for-the-badge&logo=docker&logoColor=white)](sandbox)

[![Tests](https://img.shields.io/badge/tests-179%20passing-2ea44f?style=flat-square&logo=vitest&logoColor=white)](tests)
[![Typecheck](https://img.shields.io/badge/tsc-clean-2ea44f?style=flat-square)](tsconfig.json)
[![npm audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-2ea44f?style=flat-square&logo=npm&logoColor=white)](package-lock.json)
[![Detection rules](https://img.shields.io/badge/detection%20rules-22-7C8CF8?style=flat-square)](src/core/scan/rules.ts)
[![No keys needed to scan](https://img.shields.io/badge/scanning-no%20API%20keys-7C8CF8?style=flat-square)](#quick-start)

<br>

<img src="docs/media/demo.gif" width="860" alt="Akula walkthrough: home, catalog, a skill report, methodology, submit">

<sub>A real session on a local build. Full quality: <a href="docs/media/demo.mp4">docs/media/demo.mp4</a></sub>

</div>

---

## Why

Installing a third-party skill gives it a voice inside your agent, and often a shell. Stars and download counts say nothing about either risk or value. Akula answers two questions for one exact bundle hash:

1. **Is it safe to load?** Static analysis of every file, including code blocks inside Markdown, hidden Unicode, decoded payloads and dependency checks against OSV.
2. **Does it actually help?** The same tasks run with and without the skill, on each model, and the difference comes with a confidence interval.

A report is bound to the bundle hash it was made for. Change one byte and it no longer applies.

## Screens

<table>
<tr>
<td width="50%"><img src="docs/media/catalog.png" alt="Catalog"><p align="center"><sub><b>Catalog</b>: every entry is a real scan of a public skill</sub></p></td>
<td width="50%"><img src="docs/media/report.png" alt="Skill report"><p align="center"><sub><b>Report</b>: finding with line, reason and fix; effect; permissions</sub></p></td>
</tr>
</table>

## How it works

```mermaid
flowchart LR
    subgraph In["Ingest"]
        GH["GitHub URL"] --> B
        UP["Upload / pasted text"] --> B
        B["Bundle in memory<br/>size + file limits<br/>SHA-256 bundle hash"]
    end

    subgraph Scan["Static scan (free, seconds)"]
        S1["Classify files<br/>doc / script / config"]
        S2["Rules + decoded payloads<br/>hidden Unicode, bidi, tags"]
        S3["Chains<br/>secret read + send = critical"]
        S4["Structure, permissions,<br/>deps via OSV"]
        S1 --> S2 --> S3 --> S4
    end

    subgraph Eval["Measured effect (paid, opt-in)"]
        E1["Task suite<br/>author or generated"]
        E2["Docker sandbox<br/>no network, no keys"]
        E3["Paired runs<br/>baseline vs skill, per model"]
        E4["Bootstrap 95% CI<br/>over tasks"]
        E1 --> E2 --> E3 --> E4
    end

    B --> S1
    S4 --> R
    E4 --> R
    R["Recommendation<br/>use / caution / avoid / not measured"] --> C[("Catalog<br/>SQLite")]
```

### Runtime

```mermaid
flowchart TB
    Web["Next.js app<br/>site + API"] -- enqueue job --> Q[("SQLite<br/>jobs with leases")]
    W["Worker process"] -- claim / heartbeat --> Q
    W --> Scan["scanBundle()"]
    W -. admin token .-> Host["Eval host<br/>Docker sandbox"]
    Host -- push results --> Web
    CLI["CLI<br/>add / eval / publish / doctor"] --> Q
```

The web app never runs skill code. Scans run in the worker; measurements run only on an eval host inside a sandbox, and every action that spends money needs `AKULA_ADMIN_TOKEN`.

### From evidence to a recommendation

```mermaid
flowchart TD
    A{"Scan status"} -- fail --> AV["Avoid"]
    A -- pass / warn --> M{"Effect measured?"}
    M -- no --> U["Not measured<br/>(caution if warn)"]
    M -- yes --> H{"Harms on every<br/>measured model?"}
    H -- yes --> AV
    H -- no --> I{"Significant gain<br/>on any model?"}
    I -- no --> CA["Caution"]
    I -- yes --> CL{"Clean scan, reviewed suite,<br/>run complete?"}
    CL -- yes --> USE["Use"]
    CL -- no --> CA
```

Rules that keep it honest:

- "No findings" never means "safe", and a skill without measurements shows **not measured**, never a guess.
- A generated task suite can never earn **Use** until a person reviews it.
- Fewer than 5 tasks, fewer than 2 repetitions, or more than 20% failed runs gives **not enough data**.
- Model-written review text explains a report but never changes the recommendation.

The full method, limits and the benchmark against a public malicious-skill corpus are on the `/methodology` page.

## Quick start

```bash
npm install
npm run seed   # fill the catalog with real public skills
npm run up     # site at http://localhost:3000 and the worker
```

Scanning works immediately and needs no API keys.

### Measured runs

1. Fill in the keys in `.env` (see `.env.example`).
2. Start Docker and build the sandbox image: `docker build -t akula-sandbox:1 sandbox`.
3. Check readiness: `npm run cli -- doctor`.
4. Start a run: `npm run cli -- eval <slug> 3`.

Every run costs money. `AKULA_TOKEN_BUDGET` caps it. Without your own task suite Akula generates one, but that report cannot receive **Use**. To supply a suite: `npm run cli -- suite <slug> tasks.json`.

## Commands

| Command | What it does |
|---|---|
| `npm run cli -- add <url>` | Check a repository and add it to the catalog |
| `npm run cli -- publish <slug>` | Show the report in the catalog |
| `npm run cli -- unpublish <slug>` | Remove from the catalog |
| `npm run cli -- doctor` | Check keys, Docker and the sandbox image |
| `npm test` | Run the tests |
| `npm run typecheck` | TypeScript check |

## Project layout

| Path | Role |
|---|---|
| `src/core/ingest` | Receives bundles from GitHub and uploads, in memory, with limits |
| `src/core/scan` | Static scanner, decoding, chains, permissions, dependencies |
| `src/core/eval` | Agent loop, sandboxes, task suites, paired statistics |
| `src/core/report.ts` | Recommendation rules |
| `src/db`, `src/worker` | SQLite, a job queue with leases, the worker |
| `src/app` | The site and API |
| `sandbox` | Docker image for measured runs |
| `evals` | Scanner benchmark data |

## API

| Route | |
|---|---|
| `GET /api/skills`, `GET /api/skills/:slug` | Catalog and one report |
| `POST /api/submissions` | Submit a repository or files for a scan |
| `GET /api/jobs/:id` | Job status |
| `GET /api/verify/:hash` | Check that a report matches a bundle hash |
| `POST /api/evals`, `/api/measure/*` | Measurement control, admin token only |

<div align="center">
<sub>Built by <a href="https://github.com/0xNickdev">@0xNickdev</a></sub>
</div>
