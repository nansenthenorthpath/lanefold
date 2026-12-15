# Decisions

A log of choices that are not obvious from the code, newest at the bottom. Each entry has a date, the decision, the reason and the trade-off.

## 2026-12-15 — Name, accent colour and tagline

**Decision.** The product is called **Lanefold** (slug `lanefold`). Tagline: "Plan work in lanes. Find anything in a second." / «Плануйте роботу по колонках. Знаходьте будь-що за секунду.» Accent colour is deep teal `#0f766e`, with lighter teals for secondary marks. The wordmark is three lanes of different height next to the word, kept as plain SVG text and shapes with no borrowed marks.

**Why.** The name describes the product (lanes of a board, work that folds into done) in one easy-to-type word. A check found no npm package called `lanefold` and no product or organisation using it on GitHub, only a few small personal repositories. A teal accent reads as calm and neutral next to the red/blue defaults of most boards, and passes AA contrast on white at the 700 shade.

**Trade-off.** A few unrelated personal repositories share the name, so the name offers no uniqueness guarantee. If this becomes a public product the name needs a proper trademark search.

## 2026-12-15 — Ukrainian + English full-text search inside PostgreSQL (spike, Phase 0)

**Problem.** PostgreSQL ships stemmers for English but none for Ukrainian, and the task needs "платіжка" to find "платіжний" and "ауторизація" to find "авторизація".

**Tried.** The Ukrainian Hunspell dictionary (npm `dictionary-uk@4.0.0`) installed as an `ispell` text-search dictionary, combined with the built-in `english_stem`, plus `pg_trgm` word similarity.

**Findings (PostgreSQL 16, measured in a throwaway container).**

| Case                                                               | FTS lemma match           | Trigram `word_similarity` |
| ------------------------------------------------------------------ | ------------------------- | ------------------------- |
| `картки` → `картка`, `виконавцю` → `виконавець` (other word forms) | works                     | n/a                       |
| `платіжка` vs `платіжний`                                          | **no** (different lemmas) | 0.67                      |
| `ауторизація` vs `авторизація` (typo)                              | no                        | 0.67                      |
| `авторизцая` (two errors) vs `авторизація`                         | no                        | 0.64                      |
| English `payment` vs `payments`                                    | works (`english_stem`)    | 0.69                      |

**Decision.** Search is a hybrid: `tsvector` over the `lanefold_search` configuration (Hunspell Ukrainian, then `simple`, and `english_stem` for Latin tokens) **OR** trigram `word_similarity` on the title and description. Lemmas cover word forms, trigrams cover typos and derivations such as платіжка/платіжний. Title matches are weighted above description matches (`setweight` A/B and a title similarity bonus).

**How it ships.** `docker/postgres.Dockerfile` copies the dictionary into the database image; the first migration (`20260101000000_search_foundation`) creates the extension, the dictionary and the `lanefold_search` configuration, so the same image is used by Compose and by the e2e tests.

**Rejected.** An application-side stemmer (keeps the database dumb but forks the index logic out of SQL and makes it hard to test on a real database) and an external search engine (not in the required stack).

## 2026-12-15 — Search latency on 50 000 cards (spike, Phase 0)

**Setup.** One table, 50 000 cards (about 2 000 archived), UA/EN titles and descriptions, GIN indexes on `tsv`, trigram on title and description, `labels int[]`, `custom jsonb`. Each "request" ran five queries in parallel (results page plus four facet groups: assignee, priority, labels, one custom field), each facet excluding its own filter. Local Docker Postgres on a laptop; 60 measured requests per scenario after warm-up.

| Scenario                           | p50   | p95    |
| ---------------------------------- | ----- | ------ |
| No query, no filters               | 69 ms | 100 ms |
| Query `платіжка`                   | 63 ms | 69 ms  |
| Query with a typo `авторизцая`     | 70 ms | 84 ms  |
| Query `payment` + priority filter  | 81 ms | 88 ms  |
| Four filters, no query             | 51 ms | 65 ms  |
| Query `ауторизація` + four filters | 73 ms | 89 ms  |

**Reading.** Every scenario is under the 150 ms budget with room to spare, even though each facet group re-scans the candidate set. The single-scan variant from the plan is an optimisation held in reserve.

**Caveat found during the spike.** A bulk `UPDATE` of every row left a bloated table and produced one 475 ms outlier until `VACUUM` ran. Seeding and bulk operations should use `COPY`/batched inserts and run `VACUUM ANALYZE` afterwards.

Final numbers on the real schema are recorded in the README when Phase 4 is done.

## 2026-12-15 — Toolchain notes

- **pnpm 12** fails installs on unreviewed build scripts, so `pnpm-workspace.yaml` uses `allowBuilds`.
- **Prisma 6.19** is pinned. The `latest` tag currently resolves to an 8.0 release candidate that has no `generate` step and a 7.x client, which do not work together.
- **TypeScript 5.9** is pinned. TypeScript 7 has no JavaScript compiler API, which `openapi-typescript` needs.
- **Nest needs `emitDecoratorMetadata`**, which `tsx`/esbuild does not emit; the API is built and run with `tsc` (dev uses `tsc --watch`). Tests that boot Nest will use an SWC-based Vitest plugin.
- **Docker:** one Node image runs `api`, `worker` and `migrate` with different commands.

## 2026-12-15 — Core schema: integrity in the database

**Decision.** The schema is hand-written SQL in migrations; `schema.prisma` only mirrors it so the client is typed. Same-board integrity is enforced with composite foreign keys: a card's column, assignee and labels must belong to the card's board, because `(id, board_id)` is unique on columns, labels and cards and the card carries its own `board_id`. A card's assignee must be a member of the board (`board_members`), and removing a member clears the assignee instead of blocking the removal. There is exactly one `OWNER` per board (partial unique index) and no separate owner column. `columns.card_count` is kept by a trigger on `cards`, and `CHECK (card_count <= wip_limit)` makes the WIP limit a database rule: even code that forgets to check cannot exceed it. Positions use the `"C"` collation so ordering is bytewise and identical everywhere.

**Archived cards.** An archived card keeps its `column_id` and stops counting toward the limit. If its column is later deleted the foreign key sets `column_id` to null, which is allowed only while the card is archived (`cards_column_unless_archived`). Deleting a column that still has active cards therefore fails in the database, and the API turns that into a clear 422.

**Lowering a limit.** Setting a WIP limit below the current number of cards is rejected rather than allowed with a column that is "over limit"; it keeps the invariant simple and the counter honest.

**Trade-off.** Composite keys make some joins and the Prisma relations more verbose, and the trigger adds one extra row update to every move. Both are small prices for rules that no code path can bypass.

## 2026-12-15 — Access control as a policy, not controller checks

**Decision.** Roles map to actions in one pure table (`access/board-policy.ts`) and routes declare what they need with `@BoardAccess('card.write', 'card')`. A guard resolves the board from the route (a board, card, column or custom field id), looks up the caller's membership and compares the role with the policy. Controllers contain no role checks, and the same table and membership lookup will gate real-time messages. A user who is not a member gets 403, a missing board or item gets 404, and a malformed id gets 404 without touching the database.

**Strict reading of "viewer changes nothing".** A `VIEWER` also cannot comment or take any action that writes data; reading is the only permission. Editors and owners can comment. Custom fields, board settings, members, automations and imports are owner-only.

**Login.** A wrong password and an unknown e-mail return the same 401 and take about the same time, because the password check always runs (against a throw-away hash for unknown users). Tokens are short-lived JWTs carrying only the user id; membership and role are read from the database on every request, so removing someone from a board takes effect immediately instead of when their token expires.

**Trade-off.** One extra indexed lookup per request for the membership check, in return for no stale roles.

## 2026-12-15 — Card edits: optimistic version, history in the same transaction

**Decision.** Every edit carries the `version` the client last saw. The update is a compare-and-set (`UPDATE ... WHERE id = ? AND version = ?`), so of several parallel edits exactly one wins and the others get `409 CARD_CONFLICT` with the current card in the body, which the UI can show in a conflict dialog. An edit that changes nothing does not bump the version and writes no history. The history row is written in the same transaction as the change, so a card can never change without a record of it.

**Creating cards.** The column row is locked (`FOR UPDATE`) while the WIP limit is checked, so two simultaneous creates cannot both take the last slot; the database CHECK stays as the final backstop. New cards go to the end of the column.

**Custom fields.** Values are validated against the board's field definitions (type, select options, real calendar dates) and `null` clears a value. Deleting a field removes its key from every card of the board in the same transaction.

## 2026-12-15 — Moving cards: one row, locks in a fixed order

**Decision.** A move rewrites only the moved card. The new key is generated between the two neighbours (fractional index), and only when keys grow past 24 characters is the column respread in one statement. Locks are taken card first, then the source and target columns in id order, so two moves can never wait on each other in a cycle; the test crosses ten cards each way at the same time. The WIP count is checked under the target column lock and the database CHECK stays as a backstop. Reordering inside a column is always allowed, even in a full one.

**Moves and versions.** A move ignores the card's version and does not bump it, so dragging a card never makes someone's open edit conflict. Two simultaneous moves of one card serialise on the card lock and the later one wins. Moves are recorded in history (`moved`), with the old and new column, or the old and new key for a reorder.

**Trade-off.** Every move briefly locks one or two column rows, so moves into the same column are serialised. At the expected load this is far cheaper than renumbering the column.

## 2026-12-15 — Real-time: publish after commit, fan out through Redis

**Decision.** Services never publish directly. Inside a transaction they `emit` events into a sink, and the transaction runner hands the list to the bus only after the commit succeeds, so a rolled-back change (conflict, validation failure, full column) never reaches anyone. The bus publishes to one Redis channel and every api instance subscribes and delivers to its own sockets, which is why a client on instance B sees a change made through instance A; the tests run two instances against one Redis to prove it.

**Echo suppression.** Clients send an `X-Client-Id` header with each request and the same id when connecting. Events carry the origin id and are skipped for sockets with that id, so the tab that made the change does not see it twice, while the same user's other tabs do.

**Authorization.** A socket authenticates with the JWT at connect time and must `board:join` each board, which checks membership and the read permission. Removing a member (or deleting a board) publishes an event that makes every instance take that user's sockets out of the room and send `board:revoked`; later events are not delivered and joining again is refused.

**Trade-off.** Publishing after commit is not atomic with the commit: if the process dies in between, the event is lost. Clients refetch the board when they reconnect, which covers that gap; an outbox table would close it at the cost of a relay process. Redis being down never fails a request: the publish is logged and skipped.

## 2026-12-15 — Two layers of end-to-end tests after every section

**Decision.** The API suite on a throw-away PostgreSQL and Redis (Testcontainers) checks rules and concurrency in depth. A Playwright suite then drives the built server against the compose database, as a client would: first the HTTP API, and from the interface slices onward the real pages at desktop and phone widths. Both must pass before a section is merged.

**Trade-off.** Playwright uses the shared development database and seeded users, so its tests create and delete their own data and never depend on counts.

## 2026-12-15 — Search: hybrid query, one pass for counters, and what made it fast

**Query.** Each word of the query must match, either through the full-text vector (stems for Ukrainian through Hunspell and for English) or, for words of four letters or more, through trigram word similarity. Ranking is `1 + ts_rank` for a stem match, with the title weighted above the description, and the title trigram similarity for a typo-only match. Cards that match only through the description with a typo rank last. A transposition inside a short word (such as `paymnet`) is not caught by trigrams; a missing or doubled letter is.

**Counters.** One query groups the candidate cards by assignee, priority, select-field values and a bit mask of the filters the card fails. A group's counter is the sum over cards that fail nothing except that group's own filter, so every group ignores its own filter and respects all the others. Labels are counted from a denormalised `label_ids` array kept in sync by a trigger and indexed with GIN; a covering index lets the grouping read no table pages.

**Pagination.** The cursor carries the moment the first page was taken (`as_of`) and the sort key and id of the last row. Cards created after that moment are left out, so concurrent inserts neither duplicate nor shift pages. An edit that happens mid-walk can move a card, which is accepted.

**Measured, 48 447 cards, 150 requests per scenario, worst p95** (budget 150 ms): 251 ms with nine parallel queries per request → 231 ms with one grouped pass → 213 ms with `label_ids` and a more varied data set → 200 ms with the covering index → 145 ms once the text-search query is parsed once per request instead of once per row. The last change mattered most: `plainto_tsquery` is stable, not immutable, so inside a `CASE` it was re-run, dictionary lookup included, for every candidate row.

## 2026-12-15 — Board screen: fixed-height cards, our own drop maths, and a gate for remote events

**Fixed card height.** Every card tile is 88 px, so a column is a list of equal rows. That makes virtualisation exact (only the visible rows plus a few are in the DOM, 14 at a time in a 2,000-card column) and lets the drop position be computed from the pointer: `slot = round((y − top + scrollTop) / row)`. The drag library only supplies the pointer and the overlay; it does not need every card mounted. A tall description lives in the side panel, not on the tile.

**Blocked drop.** While a card is dragged, every other column that is full (`card_count ≥ limit`) shows a hatched "Full" cover and ignores the drop. Dropping there leaves the card where it was and explains why. Reordering inside a full column is always allowed.

**Optimistic moves.** The card is moved in the cache before the request goes out. If the server answers with an error, the caches are restored from a snapshot and a message says why (for example that the column is full).

**Remote events during a drag.** Events from other members go through a gate that holds them while a card is being dragged or its move is in flight and applies them afterwards in order, so the list never reshuffles under the pointer.

**Found by the browser tests.** Appending cards to a column grew each position key by a character every few cards, and at about 400 cards the paging token exceeded its length limit. Appends now increment a length-prefixed integer, so thousands of appended keys stay at five characters or fewer; splitting between two neighbours still adds fractional digits and a column is respread when a key passes 24 characters.

## 2026-12-15 — Search screen: state in the address, list mode, server counters

**State.** The query, every filter, the archived switch and the view live in the address (`?q=…&priority=HIGH,URGENT&cf.team=Platform&view=list`), so a copied link restores the same results. Empty values are left out and unknown views fall back to the board. Typing is debounced for 250 ms before it reaches the address.

**Board or list.** Any search text or filter switches to the list of results, because cards on a board are grouped by column and a filtered board would hide most of its structure. The view toggle can also show the full list without filters. Choosing "Board" while a filter is on clears the filters rather than showing a board that ignores them.

**Counters.** The filter panel shows the counts the server returns, so every group counts with all other filters applied but not its own; values with a zero count stay visible but dimmed, and a selected value never disappears.

**Scale.** The results are paged with the server cursor 50 at a time and rendered through a virtual list with fixed-height rows, so 48,000 results scroll with about 25 rows in the page.

**Known limit.** Real-time card events refetch the open result pages, which keeps the list correct but costs a request per event while a search is open; a debounce can be added if it shows up in measurements.

## 2026-12-15 — Card panel: edit with a version, resolve a conflict by choosing

**Panel.** A card opens in a side panel addressed by `?card=<id>`, so it can be linked and survives a reload; Escape closes it and on a phone it fills the screen. The form sends only the fields that changed, with the version it was loaded from.

**Conflicts.** If the server answers 409 `CARD_CONFLICT`, the response already carries the current card. The dialog lists the fields both sides changed with their value and the user's value, and offers two actions: take theirs (reset the form to the server's card) or overwrite (send the same change again on top of the new version). Fields the other person changed that the user did not touch are kept either way. While the user is editing, a live update from someone else shows a banner instead of replacing what they typed.

**Read-only.** For a viewer the fields are disabled and the save and delete buttons are not rendered; the tile loses its drag attributes so it is a normal clickable control instead of a disabled one.

**Keyboard.** Space picks up and drops a card, Escape cancels, and Enter opens the panel, so opening a card never starts a drag by accident.

## 2026-12-15 — Dependencies: one table, a lock per board, counts computed on read

**Model.** `card_dependencies(blocker_id, blocked_id)` with both ends tied to the same board through composite foreign keys, a check that a card cannot block itself and cascading delete with the cards.

**Cycles.** Adding a link takes a transaction-level advisory lock for the board, then walks the existing links from the blocked card with a recursive query. If the walk reaches the blocker, the request fails with `DEPENDENCY_CYCLE` and the whole path (blocker, blocked, …, blocker) with titles. The lock makes two concurrent requests that would close a cycle together run one after the other, so exactly one of them wins; the test creates a triangle from three simultaneous requests five times and always ends with two links.

**Completing columns.** A move into a column marked as completing is refused with `BLOCKED_BY_OPEN_CARDS` and the list of blockers while any blocker is neither archived nor in a completing column. Blockers that are archived do not count, so archiving is a way out.

**Counts on the card.** `openBlockers` and `blocks` are computed for the cards of each response in one query by card id instead of being stored, so they can never drift from the links or the columns. When a card enters or leaves a completing column the cards it blocks get a `dependencies.changed` event and refetch.

**Search.** The blocked filter is a facet with yes and no counts. The blocked check is only evaluated when the board has at least one link, so boards without dependencies pay nothing for it.

## 2026-12-15 — Checklist: counters in the card row, order under the card lock

**Counters.** `checklist_total` and `checklist_done` live on the card and are maintained by a trigger on the items, so the board shows "3 / 7" and the search can find unfinished lists (`done < total`, with a small partial index) without joining or counting.

**Order and concurrency.** Items use the same fractional keys as cards. Every change first locks the card row, so many parallel additions (the test sends 25 at once) get distinct positions and the item limit of 100 cannot be exceeded by a race.

**History and live updates.** Adding, checking, unchecking, renaming and removing an item are recorded in the card history; a pure reorder is not. Each change publishes the refreshed card, so other members see the progress move without reloading.

## 2026-12-15 — Comments: mentions as structured tokens, edit window on the server

**Mentions.** A comment body stores a mention as `<@user-id>`, never as a name, so renaming a person or typing a look-alike name cannot create or break a mention. The composer lets the user pick from the board's members and converts the picked names to tokens on send. The server extracts the tokens, rejects any id that is not a member of the board (`MENTION_INVALID`) and stores one row per mentioned person; a database foreign key to the board's members also removes the row when the person leaves. Comments are always rendered as text, so markup in a comment is shown, not run.

**Rules on the server.** Only the author can edit, and only for 15 minutes counted by the injectable clock (tests move time instead of waiting); the author can delete at any time and the owner can delete any comment. Viewers can read but not write. System comments (for automations) have no author and carry a label.

**Also in this change.** Keyboard dragging on the board: Space picks up and drops, arrows move one column or one slot, and the drop uses the same position maths as the pointer. Closing the card panel returns focus to the tile that opened it.

## 2026-12-15 — Notifications: grouped by a one-minute window, written in the same transaction

**Triggers.** A mention (once per person per comment), a new assignment, and a change to a card where the person is the assignee made by someone else: field edits, moves into another column, checklist changes and new comments. Nobody is notified about their own action, and people who are no longer members of the board neither receive nor see notifications of that board.

**Grouping.** Each notification belongs to a window of one clock minute. A unique index on (person, card, kind, window) and `INSERT … ON CONFLICT DO UPDATE` fold every further change in that minute into the same row: the counter goes up, the list of changed fields is merged and the notification becomes unread again. Because the merge is a single statement, eight simultaneous edits still produce one row. A mention is unique per comment and person instead, so editing a comment or naming someone twice never adds a second one. Fixed minute windows mean two changes either side of a minute boundary give two entries; a sliding window would need a lock and this keeps the guarantee simple and race-free.

**Delivery.** The notification is written inside the transaction that made the change and a user-addressed event is published after the commit, so the unread badge moves in real time, only for that person, on every tab. Every socket joins a private room for its user when it connects.

## 2026-12-15 — Automations: durable runs, one key per event, depth carried in the call context

**Where a run starts.** The change that triggers a rule writes a `QUEUED` row in `automation_runs` in the same transaction, then hands its id to the queue after the commit. If Redis is down at that moment nothing is lost: the row exists, and a sweeper that runs every 30 seconds re-queues runs that stayed queued for more than 30 seconds (and runs that have been "running" for ten minutes after a crashed worker). The request never waits for a rule.

**Exactly once.** `(rule, event key)` is unique, so the same event cannot create two runs. Each action records its result in the run as it finishes; a retry continues after the last successful action instead of repeating it. The only action that can repeat is an e-mail if the process dies between sending and recording, which is the usual at-least-once limit of mail.

**Rules can change while runs wait.** A run copies the rule when it is created, so editing, disabling or deleting the rule does not change a run that is already queued or running.

**Chains.** The depth travels in an async call context while a rule's actions execute, so every change made by an action creates its runs one level deeper without passing a parameter through every service. A run at depth six is not executed; it is stored as a failed run that says the chain is deeper than five steps, and the owner is notified. The same context labels the history of everything a rule changes as "automation: <name>".

**Deadlines.** There is no timer per card. Every 30 seconds one query finds cards whose current deadline is in the past (within the last seven days) and that have no run for that exact deadline value, so a deadline moved three times fires once, for the last value, within the minute. A queued run re-checks that the card still has that deadline when it executes.

**Failures.** An action that cannot be done (full column, blockers, a missing assignee) is recorded with its message, the other actions still run, the run is marked failed and each owner of the board gets a notification. A temporary error (mail server, Redis) is retried by the queue with backoff.

## CSV import and export

**Import runs in the background, in batches.** The file is stored on disk, never held in memory. The owner uploads it, sees the detected delimiter, the headers and the first 20 rows, maps columns to card fields and starts it. Rows are read as a stream and written 500 at a time; each batch is one transaction that also advances the progress counter, so a restarted worker continues from the last committed row and counts stay exact. Files over 100 MB or 100,000 rows are refused before anything is written.

**Bad rows never stop the import.** A row with an unknown column, a bad date or priority, a missing title or a full column (WIP limit) is stored in the report with its row number, field, reason and the original cells, and the report can be downloaded as CSV. Capacity is checked under the same column lock that moves use.

**Repeating an import.** With an external key mapped and "update existing" on, a row whose key already exists updates only the fields that changed; identical rows are counted as unchanged and write nothing. Without update mode a repeated key is reported as an error, so a second upload cannot create duplicates.

**Cancel.** Cancelling keeps the cards imported so far or removes them (cards created by that import only; updates to existing cards stay).

**Export.** The export takes the same filters as search, reads 1,000 cards at a time in id order and writes to the response with backpressure, so memory stays flat for 50,000 cards. Every cell that starts with `=`, `+`, `-`, `@`, tab or carriage return gets a leading apostrophe, on export and on the error report.

## Email digest

**One digest per person per local day, at most once.** Each user row holds the next 09:00 (in their zone) as an instant, the zone it was computed in, and a unique `(user, local date)` row in `digest_log`. A sweep every minute claims one due user with `FOR UPDATE SKIP LOCKED`, writes the log row and moves the next time forward in one transaction, and only then builds and sends the mail. A second instance either skips the locked user or hits the unique key, so two workers or a restart cannot send twice. The price is at-most-once delivery: if the process dies between the claim and the send, that day's digest is lost rather than duplicated, and a failed send is recorded as failed and not retried.

**Time zones and summer time.** The next time is computed with Luxon as "09:00 on the next local day", so it stays 09:00 local across the change to and from summer time, on days of 23 and 25 hours. Changing the zone in the profile does not touch the scheduled instant; the new zone is used to compute the digest after it, which is what "applies from the next digest" means. Turning the digest off stops it; turning it on again schedules the next 09:00 and does not send a catch-up.

**Content and silence.** Cards assigned to the user that are due today or overdue (not archived, not in a done column) and mentions from the last 24 hours before the send time. If all three are empty the log row says `EMPTY` and no mail is sent. A digest that is more than 12 hours late after downtime is skipped instead of arriving in the afternoon. Mail is written in the language of the profile.

## Interface language

**What was adopted from the glass material guidance.** Glass is limited to the floating layer: the sidebar, the board toolbar, the selection bar, menus, the palette and the card panel's header strip. Cards, columns, lists, tables and form bodies stay opaque. Nothing sits on glass with another blur on top. A single component owns the material and one stylesheet owns the only `backdrop-filter`; a unit test fails if either rule is broken, and a browser test counts visible glass surfaces (at most four on a desktop, three on a phone). Radii are concentric through four variables, motion uses three named springs and two fades from one file, pressed controls compress slightly, and everything honours reduced motion.

**What was left out on purpose.** The refraction layer built from an SVG displacement map and the luminance sampling that flips foreground colour were not built: neither is needed for legibility and both cost frame time on a board with thousands of cards. The pointer-following highlight is kept for fine pointers only. The "clear" glass variant is not used because the product has no imagery behind its chrome.

**Three surface styles.** Glass, Frosted (more blur and opacity) and Solid are a per-browser setting. The system settings for reduced transparency and higher contrast, and browsers without `backdrop-filter`, switch every glass surface to an opaque one with a visible edge.

**Navigation.** There is no page header: the place is shown by the active item in the sidebar and by the toolbar, each screen sets its document title and has one visually hidden `h1`. The desktop sidebar (240 px, folds to a 56 px rail) and the phone tab bar and drawer are built from one list in `nav/navigation.ts`, so items, order, icons and labels cannot drift apart. A workspace switcher is not rendered because the product has a single workspace; archive-from-menu is not rendered because archiving a board is not part of the API.

**What was rebuilt and what was kept.** The visual layer, shell, toolbar, boards home, sign-in, inbox, my work, settings, import and the card panel layout are new. The data layer (queries, optimistic updates, drag arithmetic, event gate, search state, forms) is unchanged because it was already covered by tests and nothing about it was visual.

**Session survives a reload.** The access token now lives in `sessionStorage` instead of memory only, so a refresh does not sign the person out; it is still cleared when the tab closes and on any 401. The trade-off is that script running on the page could read it, which is why the content security policy matters.

**Undo.** Moves and archives end with a toast that offers undo for eight seconds and also answers the `Z` key. Permanent deletions are not undoable, so they ask first and name the card.

## Several API instances, presence and shared state

**One Redis channel is the whole multi-instance story.** Every API instance publishes board events to one Redis channel and subscribes to it, then delivers to its own sockets. That is why the Socket.IO Redis adapter is not used: the adapter would route socket messages between instances, while here the event is already carried by the channel, and per-socket echo suppression (by client id) needs the sockets of the local instance anyway. A test starts two Nest applications against the same Postgres and Redis and checks that an event caused on one reaches clients of both exactly once and skips the author. The `scale` compose profile adds a second API container and an nginx edge that balances both (clients use the websocket transport only, so no sticky sessions are needed).

**Presence is two sorted sets per board in Redis.** Members of `view` are `socket|user`, members of `edit` are `socket|user|card`, and the score is an expiry time. A client refreshes its entries every 10 seconds, entries live for 30 seconds, a disconnect removes them immediately, and a sweep every 10 seconds on each instance announces expiry. Because the state sits in Redis, any instance can answer for any board. Presence is announced as a full snapshot (`presence:update`), so a lost message is repaired by the next one. Viewers who cannot write never appear as editors, and a user with two tabs is shown once.

**Undo is client side.** Moves keep a stack of undo actions (the last ten); Ctrl or Cmd plus Z and the bare Z key run the newest one, and Ctrl or Cmd plus Shift plus Z is left alone. An undo is a normal move, so the WIP limit and the dependency rules apply to it. If the card has left the column it was moved to, the undo is skipped with a message; if the server refuses, the toast says why.

**Saved filters are a small table.** A row holds the user, the board, a name and the same query parameters that the address bar uses, validated against a fixed list of keys, at most 30 per user and board, names unique per user and board. Other members get a not found answer for someone else's filter.

**Keyboard dragging announces itself.** The default announcements of the drag library name internal ids, so they are replaced by messages that carry the card title, the column and the position, in the current language, in one live region. A refused drop into a full column is announced and shown as a toast.

## Production hardening

**Limits.** The API sets security headers with Helmet (the documentation page keeps a relaxed content policy), caps JSON bodies at 256 KB, and limits requests per address: 600 a minute overall and 10 sign-in attempts a minute. Counters live in the memory of each instance, so with N replicas the effective limit is N times higher; nginx adds a second limit in front. Every request writes one JSON line with the request id, status and duration.

**Health and shutdown.** `/api/health/live` says the process runs; `/api/health/ready` checks Postgres and Redis and answers 503 while the process drains. On SIGTERM the API turns unready, waits a short grace period so the balancer notices, then closes: the HTTP server stops and queue workers finish the jobs they hold before the process exits. A forced exit follows if that takes more than 30 seconds.

## Registration: e-mail verification with a six digit code

**Why verify.** Anyone can type any address into a sign-up form. Without a confirmation step a person could create an account on someone else's address, and board invitations and the daily digest would then be mailed to a stranger's inbox. A new account therefore cannot sign in until its address is confirmed. Accounts that existed before this change are marked verified by the migration, and the seed marks its users verified.

**A short code instead of a link.** The person types six digits on the verification screen, so the flow works the same on a phone that reads mail in one app and the site in another, and nothing secret travels in a URL (logs, history, referrers). The cost of a short secret is a small search space, which the other rules make up for.

**Hashed, short-lived, single use, few attempts.** The database stores an HMAC-SHA256 of the code keyed with the server secret and bound to the account id, so a leaked table cannot be searched offline without the key and equal codes of two accounts look different. A code expires after 15 minutes, is consumed by one conditional update (so two simultaneous requests cannot both win), and is blocked after 5 wrong guesses (a counter on the row, incremented atomically before the comparison); a blocked or expired code is replaced by asking for a new one, which retires every older code. Requests are also limited per address, and an account gets a new code at most once per 60 seconds, shown as a countdown. Unknown addresses and wrong codes give the same answer; an already confirmed address answers with a distinct typed error so the screen can send the person to sign in.

**No account enumeration at sign-up.** Registration and resend answer `202` with the same body whether the address is new, already registered or unknown. Registering an address that is already verified mails its owner a notice instead of a code; registering one that is still unverified sends a fresh code and ignores the new password. The password is hashed on every registration so timing does not tell the cases apart, and a unique index on `lower(email)` settles two simultaneous sign-ups. Sign-in checks the password first and only then reports `EMAIL_NOT_VERIFIED`.

**Password rule.** There was no earlier rule (sign-in accepts any non-empty password so seed accounts keep working). New passwords need 10 to 200 characters with a lower case letter, an upper case letter and a digit, and must not contain the name part of the e-mail address. The rule lives in `packages/shared` and runs in the form and on the server; the API answers with field codes that the web app translates.

**Demo and review setting: `MAIL_PREVIEW`.** Anyone who clones the repository and runs `docker compose up` has no real mail server, and the containers run with `NODE_ENV=production`, so the flag is explicit and not tied to the environment. When `MAIL_PREVIEW=true` the register and resend responses carry the code (`previewCode`) and the verification screen shows it in a card headed "TESTING ONLY EMAIL CODE", with a copy button and a notice that this is demo mode; the real mail still goes out through the mail service (Mailpit in development). `docker-compose.yml` and `.env.example` set it to true so a review works out of the box; the default in the application itself is false. Safety net: the API logs a warning at startup when it is on, `GET /api/auth/config` tells the web app whether the card may be shown (it never shows it otherwise, even if a code were present), and the code is never returned for any request while the flag is off. **Set `MAIL_PREVIEW=false` for any real deployment**: with it on, anyone who knows an address can confirm it.
