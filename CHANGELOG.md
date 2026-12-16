# Changelog

All notable changes are listed here. The format follows Keep a Changelog and the project uses semantic versioning.

## [1.0.0] - 2026-12-16

First release.

### Added

- Demo mode (`DEMO_MODE`) with one-click demo accounts on the sign-in page, a seed of ten users, and a traceability table from the brief to code and tests (`docs/SPEC-TRACE.md`).
- Registration with e-mail confirmation: `/register`, `/verify-email` (six digit code, 15 minutes, 5 attempts, resend countdown), a demo-only on-screen code card controlled by `MAIL_PREVIEW`, and a first-board template picker for accounts with no boards. Sign-in is refused with `EMAIL_NOT_VERIFIED` until the address is confirmed; existing accounts stay verified.
- Boards with columns, WIP limits that cannot be exceeded even under concurrent moves, and cards with priority, deadline, assignee, labels and typed custom fields.
- Drag and drop with fractional ordering, optimistic updates that roll back, keyboard dragging with screen reader announcements, undo of moves with Ctrl or Cmd plus Z.
- Optimistic locking for card edits with a conflict dialog that lets the person choose.
- Full-text search in Ukrainian and English with typo tolerance, filters, live facet counters, stable pagination, saved filters per user and board.
- Dependencies between cards with cycle detection, checklists, comments with mentions, grouped notifications and an inbox.
- Automations with durable, exactly-once runs, a depth limit and a deadline trigger that fires once for the latest value.
- Bulk actions with an exact report, CSV import (50,000 rows, resumable, exact error report) and export.
- Daily e-mail digest at 09:00 local time, correct on daylight saving days.
- Real-time updates that work across several API instances, and presence (who views the board, who edits a card).
- Interface in Ukrainian and English, light and dark themes, phone layout.
- Production readiness: security headers, rate limits, request limits, JSON request logs, readiness probe, graceful shutdown that lets jobs finish, non-root containers with health checks, backup and restore scripts, CI and dependency update configuration.
