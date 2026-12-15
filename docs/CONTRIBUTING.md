# Contributing

## Setup

- Node 22 (see `.nvmrc`) and pnpm 12.
- Docker with Compose for PostgreSQL, Redis and Mailpit.
- `pnpm install`, then `docker compose up -d db redis mailpit` for local development.

## Branches and commits

- Branch from an up-to-date `main`: `<type>/<issue>-<short-slug>`, for example `feat/14-card-move-wip-limit`.
- Commits follow Conventional Commits with the module as scope, imperative mood, 72 characters or fewer, no trailing period: `feat(cards): reject moves into a full column`.
- Keep branches small and reviewable. A follow-up commit is fine; do not amend or force-push after pushing.
- Merge with a merge commit; do not squash a whole branch into one commit.

## Code

- TypeScript is `strict`; no `any`.
- Comments explain why, not what. No commented-out code, no `console.*`, no TODOs.
- Controllers stay thin. Domain rules live in pure functions that can be unit-tested without a database.
- Schema changes go through SQL migrations only, and every migration is written to be backwards compatible with the previous release.
- API types for the web app are generated from OpenAPI (`pnpm gen:api-types`); never retype them by hand.

## Checks

Run `pnpm lint && pnpm typecheck && pnpm test` before opening a pull request. Concurrency, search and ordering tests run against a real PostgreSQL.

## Pull requests

Describe what changed and why in two to four sentences, list how you tested it, add screenshots for interface changes and note known gaps.
