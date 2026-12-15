<p align="center">
  <img src="docs/brand/wordmark.svg" alt="Lanefold" height="56">
</p>

<p align="center"><strong>Plan work in lanes. Find anything in a second.</strong><br>Плануйте роботу по колонках. Знаходьте будь-що за секунду.</p>

Lanefold is a collaborative Kanban board. It has WIP limits that hold under concurrency, fast Ukrainian and English search with live filter counters, dependencies between cards, automations, bulk actions, CSV import and export, a daily digest, and real-time updates that work across several server instances. The interface is in Ukrainian and English.

- [Run it](#run-it)
- [Test logins](#test-logins)
- [Architecture](#architecture)
- [Database schema](#database-schema)
- [How things work](#how-things-work): ordering, search and counters, automations, import, digests, real time
- [Performance](#performance)
- [Testing](#testing)
- [Not done](#not-done)

## Run it

### With Docker (everything)

You need Docker with Compose.

```bash
cp .env.example .env
docker compose up --build
```

`migrate` applies the migrations and the seed first, then the API, the worker and the web app start. Open http://localhost:8080 once `http://localhost:3000/api/health/ready` answers. Mail sent by the app (digests, automations) lands in Mailpit at http://localhost:8025. The API documentation is at http://localhost:3000/api/docs.

Two API replicas behind a balancer: `docker compose --profile scale up --build`, then open http://localhost:8081.

### For development

You need Node 22 and pnpm 12.

```bash
pnpm install
docker compose up -d db redis mailpit
cp .env.example .env
pnpm --filter @lanefold/api migrate
pnpm --filter @lanefold/api seed
pnpm dev:api      # http://localhost:3000
pnpm dev:web      # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `pnpm lint`, `pnpm typecheck` | ESLint and TypeScript over the whole workspace |
| `pnpm test` | unit tests (API and web) |
| `pnpm test:e2e` | API end-to-end tests on a throw-away PostgreSQL and Redis (needs Docker) |
| `pnpm test:pw` | browser tests with Playwright, including accessibility checks |
| `pnpm gen:api-types` | regenerate the web client types from the OpenAPI document |

Operations (backup, restore, scaling, going to production) are in [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Test logins

The seed creates ten users, all with the password `Password123!` and all with a confirmed address:

| User | E-mail | Notes |
| --- | --- | --- |
| Olivia Bennett | `olivia.bennett@lanefold.test` | owner of *Product roadmap* (48,000+ cards) |
| Andrew Collins | `andrew.collins@lanefold.test` | editor |
| Maria Brooks | `maria.brooks@lanefold.test` | editor |
| Thomas Miller | `thomas.miller@lanefold.test` | editor |
| Irene Turner | `irene.turner@lanefold.test` | viewer on *Product roadmap* |
| Oliver Kane | `oliver.kane@lanefold.test` | editor |
| Sophia Morgan | `sophia.morgan@lanefold.test` | viewer on some boards |
| Daniel Carter | `daniel.carter@lanefold.test` | editor |
| Emma Walker | `emma.walker@lanefold.test` | editor on *Support triage* |
| Liam Foster | `liam.foster@lanefold.test` | editor on *Support triage* |

You can also create your own account at `/register`. The address is confirmed with a six-digit code. With `MAIL_PREVIEW=true` (the default in Compose) the code is shown on screen in a card marked "TESTING ONLY EMAIL CODE", so no mail server is needed; otherwise it is sent by e-mail. The sign-in page shows a "Try the demo" block with the seed accounts while `DEMO_MODE=true` (also the Compose default).

Three boards exist: *Product roadmap* (the large one), *Mobile release* and *Support triage*. Sign in as two users in two browsers to see presence and live updates.

## Architecture

```mermaid
flowchart LR
  Browser -->|HTTP, WebSocket| Web[nginx: static app, proxy, headers]
  Web -->|/api, /socket.io| API1[API instance]
  Web -.->|scale profile| API2[API instance]
  API1 & API2 --> PG[(PostgreSQL)]
  API1 & API2 <-->|events, presence, queues| Redis[(Redis)]
  Worker[Worker: automations, bulk, import, digest] --> PG
  Worker <--> Redis
  Worker --> Mail[SMTP / Mailpit]
```

A pnpm monorepo: `apps/api` (NestJS, Prisma, BullMQ, Socket.IO), `apps/web` (React, Vite, TanStack Query, dnd-kit), `packages/shared` (roles, constants) and `packages/api-types` (types generated from OpenAPI). Business rules that matter are enforced in PostgreSQL as well as in code. Design decisions, with their trade-offs, are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Database schema

```mermaid
erDiagram
  USERS ||--o{ BOARD_MEMBERS : "belongs to boards"
  BOARDS ||--o{ BOARD_MEMBERS : has
  BOARDS ||--o{ COLUMNS : has
  BOARDS ||--o{ LABELS : has
  BOARDS ||--o{ CUSTOM_FIELDS : defines
  BOARDS ||--o{ CARDS : holds
  COLUMNS ||--o{ CARDS : contains
  USERS ||--o{ CARDS : "assigned to"
  CARDS ||--o{ CARD_LABELS : tagged
  LABELS ||--o{ CARD_LABELS : tags
  CARDS ||--o{ CARD_ACTIVITY : "history of"
  CARDS ||--o{ CARD_DEPENDENCIES : "blocks / blocked by"
  CARDS ||--o{ CHECKLIST_ITEMS : has
  CARDS ||--o{ COMMENTS : has
  COMMENTS ||--o{ COMMENT_MENTIONS : mentions
  USERS ||--o{ NOTIFICATIONS : receives
  BOARDS ||--o{ AUTOMATION_RULES : has
  AUTOMATION_RULES ||--o{ AUTOMATION_RUNS : "runs (unique per event)"
  BOARDS ||--o{ IMPORTS : has
  IMPORTS ||--o{ IMPORT_ERRORS : reports
  BOARDS ||--o{ BULK_JOBS : has
  BULK_JOBS ||--o{ BULK_JOB_ITEMS : reports
  USERS ||--o{ SAVED_FILTERS : "keeps per board"
  USERS ||--o{ DIGEST_LOG : "one per local day"
  CARDS {
    uuid id
    uuid board_id
    uuid column_id
    text title
    text position "fractional key, collation C"
    int version "optimistic lock"
    uuid assignee_id
    enum priority
    timestamptz deadline
    jsonb custom
    uuid[] label_ids "kept by a trigger"
    tsvector search "title and description"
  }
  COLUMNS {
    uuid id
    uuid board_id
    text name
    text position
    int wip_limit
    int card_count "kept by a trigger, CHECK card_count <= wip_limit"
    bool is_done
  }
```

Integrity lives in the database: composite foreign keys keep a card's column, assignee and labels inside its board, `CHECK (card_count <= wip_limit)` makes the limit a rule no code path can bypass, one `OWNER` per board is a partial unique index, and positions use the `"C"` collation so ordering is the same everywhere.

## How things work

### Card ordering

Each card has a `position` string, a fractional key such as `a1` or `a1V`. A move computes one new key between its two neighbours and writes **only the moved card**; the other cards of a 10,000-card column are never touched. Keys use base 62 and are compared bytewise, so `ORDER BY position` is the board order.

Inserting in the same gap again and again makes keys longer. When a key passes 24 characters, the column is respread in one statement, which restores short, evenly spaced keys while keeping the order. Unit tests insert at the start, at the end and between neighbours, and make 1,000 inserts in a row at the same spot; keys stay unique, ordered and bounded. Moves take locks in a fixed order (the card, then the two columns by id), so crossing moves cannot deadlock, and the WIP limit is checked under the target column lock.

### Search and counters

Search runs inside PostgreSQL. Each word of the query must match, either through the full-text vector (Hunspell stems for Ukrainian, English stemming) or, for words of four letters or longer, through trigram word similarity, which gives typo tolerance: *ауторизація* finds *авторизація*. Title matches rank above description matches. Pages use a page token that carries the instant of the first page, so cards created mid-scroll cannot cause duplicates or shifts.

The filter counters come from **one pass**. Every candidate card gets a bit mask of the filters it fails; a group's counter sums the cards that fail nothing except that group's own filter. So every counter respects all the *other* active filters and ignores its own, which is why you can see how many cards you would get by adding another value. Labels are counted from a denormalised `label_ids` array (GIN index, kept by a trigger) and a covering index lets the grouping read no table pages.

### Automations

A rule is a trigger (card created, moved, a field changed, a deadline reached), optional conditions and actions. The guarantees:

- **Idempotent runs.** The change that triggers a rule writes a `QUEUED` run in the same transaction, with a unique `(rule, event key)`. The same event can never create two runs, and each action records its result as it finishes, so a retry continues after the last successful action.
- **Durable.** If Redis is down when the run is queued, nothing is lost; a sweeper every 30 seconds re-queues stuck runs.
- **Depth limit.** A rule whose actions trigger other rules can chain; the depth travels in the call context and a chain deeper than five steps stops, is stored as a failed run that says so, and the owner is notified. Two rules that trigger each other end this way.
- **Deadline triggers fire once.** There is no timer per card. A sweep finds cards whose *current* deadline has passed and that have no run for that exact value, so a deadline changed three times fires once, for the last value.

### CSV import

The file is stored on disk and read as a stream, never held in memory. The owner previews the first rows, maps columns and starts the import; rows are written 500 at a time, each batch in one transaction that also advances the progress counter, so a restarted worker **resumes** from the last committed row and counts stay exact. Bad rows (unknown values, bad dates, a full column) never stop the import: each is stored with its row number, field, reason and original cells and can be downloaded as CSV, so the report is exact (for example 50,000 rows with 1,000 bad ones). With an external key mapped and "update existing" on, a repeated import updates changed fields and creates no duplicates. Cells that start with `=`, `+`, `-` or `@` are defused on export.

### Digests

One digest per person per local day, **at most once**. Each user row holds the next 09:00 in the user's zone as an instant; a unique `(user, local date)` log row is written in the same transaction that moves the schedule forward, claimed with `FOR UPDATE SKIP LOCKED`, and only then is the mail sent. Two workers or a restart cannot send twice; the price is that a crash between the claim and the send loses that day's mail instead of duplicating it. The next time is computed as "09:00 on the next local day" with Luxon, so it stays 09:00 local across daylight saving changes (23 and 25 hour days) and in zones with half-hour offsets; tests cover Kyiv, New York, Sydney, Kolkata, St John's and Adelaide on change days.

### Real time, presence, undo

Services emit events inside a transaction and the runner publishes them to one Redis channel **after the commit**, so a rolled-back change never reaches anyone. Every API instance subscribes and delivers to its own sockets, so a client on instance B sees a change made through instance A (a test starts two instances against one Postgres and Redis). Sockets authorise per board and are dropped when a member is removed. Presence (who views a board, who edits a card) is stored in Redis sorted sets with a 30 second expiry refreshed every 10 seconds. Ctrl or Cmd plus Z undoes the last moves in order; keyboard dragging (Space, arrows, Space, Escape) announces each step to screen readers.

### Security

Argon2 password hashes, short-lived JWTs, a role policy table checked on every route (a test walks every route as five kinds of caller), membership read from the database on each request, Helmet headers, CSP at the proxy, request and rate limits, and a SQL-injection-safe query layer (parameterised queries only).

## Performance

Measured on a laptop (Apple silicon, PostgreSQL 16 in Docker) with `scripts/bench-search.ts` against the *Product roadmap* board: 48,465 cards, 150 requests per scenario, one process, warm cache. Every search response includes the facet counters, so the "facet counts" row is the search itself. The budget is 150 ms at the 95th percentile.

| Scenario | p50 ms | p95 ms | Within 150 ms |
| --- | ---: | ---: | :---: |
| no query, no filters | 125.8 | 146.7 | yes |
| plain term (UA) | 39.2 | 40.0 | yes |
| plain term (EN) | 48.3 | 50.3 | yes |
| typo term | 143.5 | 146.3 | yes |
| two words | 14.4 | 20.9 | yes |
| filters: priority + assignee + label | 187.6 | 270.0 | **no** |
| query + filters | 99.9 | 102.5 | yes |
| custom field filter | 179.9 | 250.3 | **no** |
| deadline range | 28.8 | 45.5 | yes |
| deep pages (page 20, one request) | 48.9 | 55.1 | yes |
| column page (50 cards) | 6.7 | 11.5 | yes |
| move a card inside its column | 37.2 | 41.7 | yes |

Two scenarios miss the budget: searches that combine several filters (priority, assignee, label) and the custom field filter take about 250-270 ms at the 95th percentile on a 48,000-card board, because the counters scan every card of the board. Everything else, including the plain and typo searches, is within it.

Method and the history of what made search fast are in [docs/DECISIONS.md](docs/DECISIONS.md#2026-12-15--search-hybrid-query-one-pass-for-counters-and-what-made-it-fast). Raw output of the final run is kept in `.work/` while developing and summarised in [docs/TESTING.md](docs/TESTING.md).

## Testing

Unit, API end-to-end (real PostgreSQL and Redis through Testcontainers), and browser tests (Playwright with axe accessibility checks). The twelve mandatory behaviours and where each is tested are listed in [docs/TESTING.md](docs/TESTING.md), together with the mutation checks that prove the key tests fail when the behaviour breaks.

## Not done

Honest list of what is missing or limited:

- No password reset, single sign-on or refresh tokens; access tokens last 12 hours. Registration confirms the address by a code, and the on-screen test code is for demos only.
- Rate limit counters live in each API instance's memory, so with several replicas the effective limit multiplies (the proxy adds its own limit in front).
- Real-time delivery is publish-after-commit, not transactional: if the API dies between commit and publish the event is lost and clients repair it by reloading on reconnect. An outbox table would close the gap.
- Digests are at-most-once by design: a crash after the claim loses that day's mail.
- Undo covers card moves only and is kept in the browser tab; it is lost on reload.
- Typo tolerance does not catch a transposition inside a short word (`paymnet`); a missing or doubled letter is caught.
- Cards have no file attachments, time tracking or board templates.
- Images ship the whole workspace, including development dependencies; a `pnpm deploy` slim image would be smaller.
- Search with several filters on a 48,000-card board is slower than the 150 ms budget (see Performance).
- The CI workflow file is included but has not run on a hosted runner yet.

## Contributing and security

See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## Security notes

- **`MAIL_PREVIEW` is a demo and review setting.** `docker-compose.yml` and `.env.example` turn it on so that registration works without a mail server: the e-mail verification code is returned by the API and shown on the verification screen in a card headed "TESTING ONLY EMAIL CODE". With it on, anyone who knows an address can confirm it. **Set `MAIL_PREVIEW=false` for any real deployment.** The API logs a warning at startup while it is on, and never returns a code while it is off.

## License

MIT
