# Testing

Four layers, all runnable from the repository root.

| Layer          | Command                   | What it covers                                                                                                                        |
| -------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Unit           | `pnpm test`               | pure rules: ordering keys, digest schedule, automation logic, search query parsing, cycle detection, web hooks and components         |
| API end-to-end | `pnpm test:e2e`           | the real application against a throw-away PostgreSQL and Redis (Testcontainers): rules, concurrency, authorization, queues, real time |
| Browser        | `pnpm test:pw`            | Playwright against the built API and the Vite app, desktop and 390 px phone, with axe accessibility checks                            |
| Performance    | `scripts/bench-search.ts` | Latency of search, board load and moves on 48,000 cards                                                                               |

Docker must be running for the API end-to-end suite and for Playwright (it uses the compose database).

## The twelve mandatory behaviours

A test counts only if it fails when the behaviour breaks. Items 2, 3, 6 and 10 were checked by breaking the behaviour on purpose (see the next section).

| #   | Behaviour                                                                                 | File                                                                                            | Test                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Card ordering: start, end, between, 1,000 inserts in one spot                             | `apps/api/src/ordering/fractional-index.spec.ts`                                                | `inserts at the start`, `inserts at the end`, `inserts between two neighbours`, `keeps order after 1000 insertions in the same spot, rebalancing when keys grow`                                                                                                                                                                                                                                     |
| 2   | Two saves of one card from the same version: one wins, one gets 409 with the current card | `apps/api/test/cards.e2e-spec.ts`                                                               | `lets exactly one of several parallel edits win`, `answers 409 with the current card when the version is stale`                                                                                                                                                                                                                                                                                      |
| 3   | WIP limit 5 with 4 cards, many parallel moves: exactly one passes                         | `apps/api/test/card-move.e2e-spec.ts`                                                           | `lets exactly one of 20 parallel moves into a column with limit 5 and 4 cards succeed`                                                                                                                                                                                                                                                                                                               |
| 4   | Typo search and facet counters under several filters                                      | `apps/api/test/search.e2e-spec.ts`                                                              | `finds a misspelled word: ауторизація finds авторизація`, `counts each group with the other filters applied but not its own`, `keeps the counters right for several filters at once`                                                                                                                                                                                                                 |
| 5   | A rejected move puts the card back and shows a toast                                      | `apps/web/src/board/use-move-card.spec.tsx`, `tests/pw/board.ui.spec.ts`                        | `puts the card back and shows an error toast when the server rejects the move`, `puts the card back and explains when the server refuses the move`                                                                                                                                                                                                                                                   |
| 6   | Dependency cycles, including a long one and a self link                                   | `apps/api/src/dependencies/dependency-cycles.spec.ts`, `apps/api/test/dependencies.e2e-spec.ts` | `rejects a card that blocks itself`, `rejects the closing link of a chain of seven cards and names every card on the path`, `rejects a long cycle through seven cards and reports the whole path`, `never lets concurrent requests build a cycle together`                                                                                                                                           |
| 7   | Bulk action on 1,000 cards with impossible moves: exact report                            | `apps/api/test/bulk.e2e-spec.ts`                                                                | `handles 1,000 cards where some moves are impossible: only the allowed ones change and the report is exact`                                                                                                                                                                                                                                                                                          |
| 8   | One notification per mention; changes within a minute grouped                             | `apps/api/test/notifications.e2e-spec.ts`                                                       | `creates exactly one notification for a mention, even if the person is named twice or the comment is edited`, `merges several changes of one card within a minute into one notification and starts a new one in the next minute`                                                                                                                                                                     |
| 9   | A rule fires on a move; two rules that trigger each other stop at the depth limit         | `apps/api/test/automation.e2e-spec.ts`                                                          | `removes a label and checks every checklist item when a card is moved to Done, in the background`, `stops two rules that trigger each other at five steps and records the stop as an error`                                                                                                                                                                                                          |
| 10  | A deadline changed three times fires once, with the last value                            | `apps/api/test/automation.e2e-spec.ts`                                                          | `fires the deadline rule once, for the latest deadline, and sends the e-mail`                                                                                                                                                                                                                                                                                                                        |
| 11  | Import of 50,000 rows with 1,000 bad ones; a repeat creates no duplicates                 | `apps/api/test/imports.e2e-spec.ts`                                                             | `imports 50,000 rows with 1,000 bad ones, reports exactly which, and a repeat with updates makes no duplicates`                                                                                                                                                                                                                                                                                      |
| 12  | Digest at 09:00 local time across zones and daylight saving changes                       | `apps/api/src/digest/digest-schedule.spec.ts`                                                   | `is 09:00 in the zone of the user, not in UTC`, `stays at 09:00 local across the spring change to summer time`, `stays at 09:00 local across the autumn change back to winter time`, `handles the change day in the southern hemisphere and in the United States`, `keeps 09:00 local in zones with a half-hour offset on both change days`, `measures a local day of 23 or 25 hours on change days` |

Also covered: the authorization matrix (every route as five kinds of caller, `authorization-matrix.e2e-spec.ts`), `GET /api/my-work` and the board list extras (`my-work.e2e-spec.ts`), hardening (`hardening.e2e-spec.ts`, `rate-limit.e2e-spec.ts`) and the bonuses:

| Bonus                | Tests                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Z1 several instances | `realtime.e2e-spec.ts`: an event caused on one instance reaches clients of both exactly once and skips the author                     |
| Z2 presence          | `presence.e2e-spec.ts` (join, leave, expiry, two tabs, editors, two instances), `tests/pw/presence.ui.spec.ts` (two users)            |
| Z3 undo              | `use-move-card.spec.tsx` (ordered undo, refused undo, stale card, typing), `tests/pw/undo.ui.spec.ts`                                 |
| Z4 saved filters     | `saved-filters.e2e-spec.ts` (including the authorization cases), `SavedFilters.spec.tsx`, `tests/pw/saved-filters.ui.spec.ts`         |
| Z5 keyboard dragging | `tests/pw/keyboard-drag.ui.spec.ts` (move, announcements, Escape, full column, persisted order), `tests/pw/board-keyboard.ui.spec.ts` |

## Mutation checks

For items 2, 3, 6 and 10 the behaviour was broken in the code and the matching tests were run; each had to fail.

| Item | Change made                                                                                    | Result                               |
| ---- | ---------------------------------------------------------------------------------------------- | ------------------------------------ |
| 2    | version comparison removed from the card update (both the check and the `WHERE version` guard) | 2 end-to-end tests failed            |
| 3    | WIP check on cross-column moves removed                                                        | 2 end-to-end tests failed            |
| 6    | cycle path ignored when linking cards                                                          | 3 end-to-end and 2 unit tests failed |
| 10   | event key of the deadline trigger made unique per sweep                                        | 2 end-to-end tests failed            |

The sources were restored after each run.

## Final run

Run on `main` before tagging 1.0.0, on a laptop with Docker:

| Step                          | Result                                                              |
| ----------------------------- | ------------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck` | clean                                                               |
| `pnpm test`                   | 119 API and 110 web unit tests passed                               |
| `pnpm test:e2e`               | 30 files, 644 tests passed                                          |
| `pnpm test:pw`                | 187 passed, 34 skipped (desktop-only or phone-only cases), 0 failed |
| `scripts/bench-search.ts`     | every scenario within 150 ms at p95 (see README)                    |
