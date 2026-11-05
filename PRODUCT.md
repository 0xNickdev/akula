# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated by the user ("как будет качественней"). Next.js App Router, TypeScript, SQLite with a separate worker process and a job queue. Chosen to run without Docker for the app itself and to move to Postgres later.

## Users

People who install third-party AI skills into Claude Code, OpenCode and similar tools, and skill authors. They decide whether a skill is safe and whether it actually improves an agent. Inferred from the project description.

## Product Purpose

Akula checks agent skills (SKILL.md and bundled files): a security scan, measured with/without-skill effect per model, compatibility, a short text review, and one recommendation. A catalog lists verified skills with those metrics.

## Positioning

The measured per-model delta with a confidence interval, bound to an exact bundle hash. Static scanning alone is a commodity; neutral effect data is the differentiator.

## Capabilities and Constraints

- A report is valid for one bundle hash only.
- "No findings" never means "safe"; a skill without evals shows "not measured".
- LLM text review explains but never changes the recommendation.
- Skill code runs only in a sandbox. There is no unsandboxed mode.
- Actions that spend money require an admin token.

## Brand Commitments

Name: Akula. Visual reference pinned by the user: swarms.world (dark, thin borders, pill badges). Cards are horizontal, have no images, use one main colour, and add red/yellow/green only for audit metrics.

## Evidence on Hand

Catalog entries are real scan results of public GitHub skills. No effect measurements exist until API keys are provided. Never invent metrics, users or testimonials.

## Product Principles

1. Never overstate: unmeasured stays visibly unmeasured.
2. A false accusation is as bad as a miss.
3. Evidence before verdict: every recommendation lists its reasons.

## Accessibility & Inclusion

Status is never carried by colour alone. English is the interface language.
