# Brief traceability

Each requirement of the brief, where it lives and what proves it. Paths are relative to the repository root; `e2e` files are in `apps/api/test/`, browser specs in `tests/pw/`.

## Stack and delivery

| Requirement                                                                                       | Where                                                     | Proof                                                   |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| React 18, TypeScript, TanStack Query, React Hook Form + Zod, router, drag-and-drop library        | `apps/web` (react-router, dnd-kit)                        | `apps/web/package.json`                                 |
| NestJS, class-validator, Swagger, BullMQ                                                          | `apps/api`                                                | `/api/docs`, `api-smoke.api.spec.ts` (OpenAPI document) |
| PostgreSQL 15+, migrations only                                                                   | `apps/api/prisma/migrations` (hand-written SQL)           | `schema.e2e-spec.ts`                                    |
| One `docker compose up` for PostgreSQL, Redis, Mailpit, API, web; migrations and seed in one step | `docker-compose.yml` (`migrate` service)                  | clean-clone run recorded in `docs/TESTING.md`           |
| Login by e-mail and password, JWT                                                                 | `apps/api/src/auth`                                       | `auth.e2e-spec.ts`                                      |
| Public repository, meaningful history                                                             | GitHub `main`, one branch per slice merged with `--no-ff` | `git log --graph`                                       |
| `.env.example`, no secrets                                                                        | `.env.example`                                            | secret scan of the full history before publishing       |
| README: run, logins, schema, ordering, search and counters, guarantees, measurements, not done    | `README.md`                                               |                                                         |

## Domain rules

| #   | Rule                                                | Where                                            | Proof                                                                                   |
| --- | --------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| 1   | VIEWER cannot change anything                       | `apps/api/src/access` policy table               | `authorization-matrix.e2e-spec.ts` (every route, five callers), `api-smoke.api.spec.ts` |
| 2   | Card and column order set by dragging and persisted | `apps/api/src/ordering`, `columns`, `cards` move | `card-move.e2e-spec.ts`, `board.ui.spec.ts`, `keyboard-drag.ui.spec.ts`                 |
| 3   | A move costs the same regardless of column size     | fractional keys, only the moved row is written   | `fractional-index.spec.ts`, README "Card ordering", bench "move a card"                 |
| 4   | WIP limit never exceeded, also under concurrency    | column lock + `CHECK (card_count <= wip_limit)`  | `card-move.e2e-spec.ts` (many parallel moves), `stress.e2e-spec.ts`                     |
| 5   | Stale save rejected with the current card           | `version` column, 409 with the card              | `cards.e2e-spec.ts`, `ConflictDialog.tsx`, `card-panel.ui.spec.ts`                      |
| 6   | Moves: last one wins                                | move ignores version                             | `card-move.e2e-spec.ts`                                                                 |
| 7   | Custom values validated, unknown fields rejected    | `apps/api/src/cards/custom-values.ts`            | `custom-values.spec.ts`, `cards.e2e-spec.ts`                                            |
| 8   | Deleting a field removes its values                 | custom-fields service, one transaction           | `cards.e2e-spec.ts` (removes a deleted field from every card)                           |
| 9   | Change and history saved together                   | history written in the same transaction          | `cards.e2e-spec.ts` (saves nothing when the history entry cannot be written)            |

## Backend

| Requirement                                                                                                         | Where                                           | Proof                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| Access checked on every request and every real-time message                                                         | `BoardAccess` guard, socket board authorisation | `authorization-matrix.e2e-spec.ts`, `realtime.e2e-spec.ts`                     |
| Unified error `{ code, message, details? }`                                                                         | `apps/api/src/common/errors`                    | `error-response.spec.ts`, `api-smoke.api.spec.ts`                              |
| All listed routes (login, boards, columns, custom fields, cards, move, activity with paging, search)                | controllers under `apps/api/src`                | `authorization-matrix.e2e-spec.ts` route table                                 |
| Search in title and description, title weighs more                                                                  | `search_vector` weights A/B                     | `search.e2e-spec.ts`                                                           |
| Typos and word forms, Ukrainian and English                                                                         | Hunspell dictionaries + trigram similarity      | `search.e2e-spec.ts` (_ауторизація_ → _авторизація_, _платіжка_ → _платіжний_) |
| Filters: assignee, priority, labels, deadline range, every custom field; OR inside, AND across                      | `search-sql.ts`                                 | `search.e2e-spec.ts`                                                           |
| Counters per value ignoring their own group                                                                         | one-pass bit mask, `search.service.ts`          | `search.e2e-spec.ts` (combined filters)                                        |
| Relevance order with a query, otherwise newest change first                                                         | `search.service.ts`                             | `search.e2e-spec.ts`                                                           |
| Stable paging while cards are added                                                                                 | page token with the first page's instant        | `search.e2e-spec.ts`                                                           |
| p95 at most 150 ms on 50,000 cards                                                                                  | indexes, one-pass counters                      | `scripts/bench-search.ts`, README "Performance"                                |
| Real-time for create, edit, move, delete of cards and columns; only committed changes; author does not get it twice | publish after commit, author skipped            | `realtime.e2e-spec.ts`                                                         |

## Database

| Requirement                                                                                              | Where                                                            | Proof                                |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Integrity in the database                                                                                | composite foreign keys, CHECKs, partial unique indexes, triggers | `schema.e2e-spec.ts`                 |
| Seed: 3 boards, one with 50,000 UA and EN cards, 10 users, 15 labels, 3 custom fields of different types | `apps/api/prisma/seed.ts`                                        | seed output, `api-smoke.api.spec.ts` |

## Frontend

| Requirement                                                                                          | Where                                                   | Proof                                                                                |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Screens: login, board list, board, search, card panel                                                | `apps/web/src/pages`, `board`, `search`, `card`         | `shell.ui.spec.ts`, `board.ui.spec.ts`, `search.ui.spec.ts`, `card-panel.ui.spec.ts` |
| Drag cards within and across columns, drag columns                                                   | `BoardView.tsx`, `ColumnView.tsx`                       | `board.ui.spec.ts`                                                                   |
| WIP fill visible ("5 / 6"); full column refused and shown during the drag                            | `ColumnView.tsx` (meter, blocked state)                 | `board.ui.spec.ts`, `keyboard-drag.ui.spec.ts`                                       |
| Search field, facets with counters, custom fields as filters, list mode, highlight, state in the URL | `apps/web/src/search`                                   | `search.ui.spec.ts`                                                                  |
| Card panel: fields, custom fields from board settings, history                                       | `CardPanel.tsx`                                         | `card-panel.ui.spec.ts`                                                              |
| Optimistic move, rollback with a message                                                             | `use-board-mutations.ts`                                | `use-move-card.spec.tsx`, `board.ui.spec.ts`                                         |
| Remote changes during a drag applied after the drop                                                  | gate in `BoardView.tsx` / `use-board-socket.ts`         | `board.ui.spec.ts`                                                                   |
| Conflict: take theirs or overwrite                                                                   | `ConflictDialog.tsx`                                    | `card-panel.ui.spec.ts`                                                              |
| Smooth scrolling of 50,000 results; 2,000+ card column                                               | TanStack Virtual in `ResultsView.tsx`, `ColumnView.tsx` | `search.ui.spec.ts`, `board.ui.spec.ts`                                              |
| Loading, empty and error states on every screen                                                      | each page                                               | `keyboard-and-errors.ui.spec.ts`, `pages.spec.tsx`                                   |
| API types not duplicated                                                                             | `packages/api-types` generated from OpenAPI             | `pnpm gen:api-types`                                                                 |

## Extra features

| Feature                                                                                                                                                                                                                                                                                                     | Where                        | Proof                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------- |
| Dependencies: no cycles (with the path in the error), done columns, blocker counts, blocked filter                                                                                                                                                                                                          | `apps/api/src/dependencies`  | `dependency-cycles.spec.ts`, `dependencies.e2e-spec.ts`, `dependencies.ui.spec.ts`    |
| Checklist: add, check, rename, reorder, delete, progress on the tile, "not complete" filter                                                                                                                                                                                                                 | `apps/api/src/checklist`     | `checklist.e2e-spec.ts`, `checklist.ui.spec.ts`                                       |
| Comments: 15-minute edit window, delete own, owner deletes any, @mentions of members only with autocomplete, live updates                                                                                                                                                                                   | `apps/api/src/comments`      | `comment-rules.spec.ts`, `comments.e2e-spec.ts`, `comments.ui.spec.ts`                |
| Notifications: mention, assignment, change of own card, none for own actions, live count, paging, open marks read, read all, grouping within a minute                                                                                                                                                       | `apps/api/src/notifications` | `notification-rules.spec.ts`, `notifications.e2e-spec.ts`, `notifications.ui.spec.ts` |
| Archive and restore (end of its column, or first column) and "show archived" filter                                                                                                                                                                                                                         | `apps/api/src/lifecycle`     | `archive.e2e-spec.ts`                                                                 |
| Bulk actions, "all by filter", exact report, history and real-time per card, background with progress above 500                                                                                                                                                                                             | `apps/api/src/bulk`          | `bulk.e2e-spec.ts`, `bulk.ui.spec.ts`                                                 |
| Automations: triggers, conditions, actions including e-mail and system comment, background, depth 5 stop, failure log and owner notice, durable and once-only, deadline once for the latest value, history marker, log with paging and filters, disable, rule changes do not affect running runs (snapshot) | `apps/api/src/automation`    | `automation-logic.spec.ts`, `automation.e2e-spec.ts`, `automations.ui.spec.ts`        |
| CSV import up to 100,000 rows: mapping incl. custom fields, preview of 20 rows, background progress, cancel keep or roll back, error report and CSV of bad rows, update by external ID, streaming                                                                                                           | `apps/api/src/imports`       | `row-parser.spec.ts`, `imports.e2e-spec.ts`                                           |
| CSV export of the board or the current filter without memory growth                                                                                                                                                                                                                                         | `export.service.ts`          | `imports.e2e-spec.ts`                                                                 |
| Daily digest at 09:00 local: due today, overdue, mentions; none when empty; once per day across restarts and instances; profile toggle and time zone from the next digest                                                                                                                                   | `apps/api/src/digest`        | `digest-schedule.spec.ts`, `digest.e2e-spec.ts`                                       |

## Mandatory tests and bonuses

The twelve mandatory tests and the five bonuses are mapped to files and test names in [TESTING.md](TESTING.md).
