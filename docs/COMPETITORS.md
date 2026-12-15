# What other planning tools teach us

Notes on workflows and patterns, written from the public product pages, change logs and help centres of five tools. Nothing here is copied: no branding, wording, layout or icons. For each tool, three things people like and two frictions people raise, and what Lanefold does about them.

## Linear

Liked: everything is reachable from the keyboard and the command menu; changes feel instant because the interface updates before the server answers; shortcut keys are printed next to the action they trigger.

Friction: the density and the amount of shortcuts can overwhelm a newcomer; boards for people who are not engineers are an afterthought.

In Lanefold: one palette (`Ctrl K` or `⌘K`) for pages, boards, cards and commands; `[` folds the sidebar, `G` then a letter jumps to a screen, `C` creates a card, `Z` undoes; every move is applied optimistically and rolled back with a plain message if the server refuses; the `?` sheet lists the keys, and keys appear in menus beside the action.

## Trello

Liked: dragging cards is immediate and obvious; a card is quick to create at the bottom of a column; simple automation written as a sentence.

Friction: limits on columns are only advisory; searching across a large board is slow and shallow.

In Lanefold: a work-in-progress limit is enforced by the database, and the interface explains why a drop was refused; adding cards keeps the field open for the next one and accepts pasted lines; search is built on full text plus trigram matching with facet counts, and was measured at a 95th percentile of about 145 ms on 48,000 cards; automations are written as sentences in the rule dialog.

## Jira

Liked: limits per column with a visible highlight; saved filters; a query syntax for power users.

Friction: heavy screens and many required fields before a simple task exists; configuration that only an administrator understands.

In Lanefold: a card needs only a title; custom fields are optional and live under the card; the limit highlight turns amber at 80% and red at the limit; filters live in the address bar so any view can be bookmarked or sent to a colleague.

## Notion

Liked: starting points instead of a blank page; views over the same data (board and list).

Friction: large databases get slow; the freedom to build anything makes it unclear where to begin.

In Lanefold: a new board starts from a choice of column sets (kanban, bug triage, content plan, personal); board and list are two views of one search with the same filters; the demo workspace opens with believable boards rather than an empty screen.

## Asana

Liked: a "my work" page that gathers what is assigned to you across projects; clear due dates with overdue shown in red.

Friction: notifications multiply quickly and are hard to triage; dependencies are easy to create and easy to forget.

In Lanefold: "My work" lists open cards assigned to you across boards grouped by overdue, next seven days, later; notifications collapse repeated changes to one card into one entry per minute and are triaged in the inbox by day; dependencies block moving a card into a done column while a blocker is open, and cycles are rejected with the path shown.
