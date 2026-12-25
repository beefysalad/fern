# Projects redesign: design

Date: 2026-12-25. Status: approved by the owner, 2026-12-25.

Mockup (clickable): https://claude.ai/artifact/FN3dpjUcAW257WtU4UGYVV

This builds on `2026-12-24-projects-and-tickets-design.md`. Anything not mentioned here stays as that document says. Where the two differ, this one wins.

## Intent and why

The owner wants to move their project issues from GitHub into Fern, and asked for "a redesign and a richer project section", then for "cards for the projects, richer and modern board, rich fields, just like in jira".

It is still for one person. "Like Jira" means the depth of the board, the fields and the ticket page, not team features.

What their GitHub issues showed (seven repos, 2026-12-25):
- 65 open issues. The longest issue is 9,218 characters and the longest title 119, so both fit today's limits.
- 10 of their comments are longer than Fern's 1,000-character note limit. The longest is 3,247.
- 9 issues were closed as not planned. Fern can only say Done or delete.
- Most comments on Wanderly are from a bot.
- 8 issues contain images.
- 25 of Kaze's 58 issues were filed from another GitHub account, so issues will keep arriving on GitHub after a move.

## Goals

- A Projects page of compact cards that says what is in progress, late and blocked.
- A board with rich cards, swimlanes, filters and adding in place; a table with inline and bulk editing; a timeline of epics.
- A ticket page where every field can be edited in place.
- Epics, sub-tickets, start dates, Urgent, Won't do, several blockers, related tickets, own notes and a history of changes.
- Moving issues from GitHub, as often as wanted, without duplicates.
- Assistants can use every new field.

## Non-goals

- Assignees, mentions, sharing, permissions, sprints, story points, custom fields, custom statuses, automations.
- Two-way sync with GitHub, or any change made on GitHub.
- Live PR status. It comes after the owner has used this for a while.
- Showing images inside tickets. They stay links.
- Touch dragging. On a phone a card moves through its menu.

## Anti-goals

- Big coloured tiles or oversized type, or a page so bare it says nothing. The owner rejected both. Match the mockup's density.
- A small ticket feeling like a form. A title alone is still enough.
- Losing the work already done on safe saving, drafts, sign-out warnings and conflict handling. The look changes; that code stays.
- Pop-up dialogs. Small menus next to a field are fine.

## Approaches considered

**Building it**
- **A. Redesign the screens on top of today's data and saving code, and extend the data (chosen).** Keeps the tested ordering, locking, drafts and conflict handling. Costs some care when fitting new screens to old hooks.
- **B. Rewrite the section from the mockup's code.** Faster to look right, but the mockup has no server, no conflicts and no drafts, so all of that would be rebuilt.

**Epics and sub-tickets**
- **A. One `parent` link between tickets, with Epic as a ticket type (chosen).** One rule, and epics get a page, notes and history for free.
- **B. A separate Epic table.** Cleaner names, but a second set of pages, tools and rules.

**Getting issues from GitHub**
- **A. A GitHub App the owner connects once (chosen in conversation).** Pick the repos, read-only, can be disconnected.
- **B. A pasted personal access token.** Quicker to build, but has to be made and replaced by hand.
- **C. GitHub sign-in (OAuth app).** Reading private repos would need write access to code as well.
- **D. Letting Claude copy issues with `gh`.** Needs no connection, but has no review screen or undo.

## Delivery

Four phases, in this order. Each works by itself and has its own changelog entry.

1. **Fields and ticket page:** data, server rules, assistant tools, ticket page, create page.
2. **Projects page and board.**
3. **List and timeline.**
4. **GitHub import**, and taking a project out as Markdown.

A control for a later phase is not shown until that phase ships.

## Data

**Ticket, changes:**

| Field | Rule |
|---|---|
| `type` | adds EPIC |
| `priority` | adds URGENT, above HIGH |
| `color` | only for an epic, one of the project colors |
| `parentId` | a ticket in the same project; see below |
| `startDate` | a day; not after the due date when both are set |
| `wontDo` | true only when the status is DONE |
| `issueUrl` | `https://github.com/<owner>/<repo>/issues/<n>`, shown as "#n" |

`shipsIn` is shown as Version. `environment` is shown as Environment. `linkUrl` stays as "Other link", shown only when it has a value or is added from the panel.

**Parent.** Three levels at most: epic, ticket, sub-ticket. An epic has no parent. A ticket's parent is an epic, or a ticket that is not itself a sub-ticket. No loops. A sub-ticket belongs to its parent's epic and cannot be given another. A ticket with sub-tickets cannot be put under a ticket that is not an epic. A ticket with a parent or sub-tickets can become an epic only after its parent is removed; its sub-tickets then become the epic's tickets. An epic with tickets cannot become another type. Deleting a parent leaves its children without one, and undo brings the link back.

**TicketLink** (new): two tickets of the same project and a kind, BLOCKS or RELATES. Unique per pair and kind, never to itself. Blocking has no loops, across any number of blockers. Relates is stored once and shown on both sides. At most 20 links per ticket.

**TicketActivity, changes:** `kind`, HISTORY or NOTE; `editedAt`; and the text limit goes from 1,000 to 10,000.
- History is written for creation, status, type, priority, size, parent, labels, dates, version, environment, branch, PR and links, by whom, with the old and new value. Title, description and "left off" are not logged, as today.
- The owner can add, edit and delete their own notes. Assistants' notes and history cannot be changed.

**GithubConnection** (new): one per person. Access and refresh token, both encrypted, when each expires, the GitHub login, and whether it needs reconnecting. Deleted with the account.

**Moving today's data**, in the migration:
- `blockedById` values become BLOCKS links. The column stays unused for one release, so the running version keeps working during the deploy, and is dropped later.
- Existing activity: "Created" and "Moved to ..." become HISTORY, everything else NOTE.
- A `linkUrl` that is a GitHub issue moves to `issueUrl`. WAND-1 is one.
- PostgreSQL cannot use a new enum value in the transaction that adds it. Checks that mention EPIC compare the type as text, or go in a second migration.

## Rules that follow from the new fields

- **Epics** are not cards on the board, are not on Today, and do not count as tickets in Doing or in a project's numbers. They appear as chips, swimlanes, filters and timeline rows, and in the list when grouped by epic. Their status is set by hand.
- **Won't do** closes a ticket: it sits in Done, struck through with a "Won't do" mark, and frees what it was blocking. It is left out of progress numbers. Reopening clears it. Undo restores it.
- **Blocked** means at least one blocker is open.
- **Overdue** compares with today in the account's time zone, as Today does.
- **Progress** on a ticket shows its sub-tickets and its ticked steps separately. An epic's progress counts all tickets under it.

## Screens

Follow the mockup for layout, content and behavior, using Fern's tokens and components for the look. The mockup's code is not copied.

- **Projects:** search, sort (last activity, name, next due, open tickets), the card grid, tickets due in the next two weeks across projects, parked projects. Last activity is the latest change to any of the project's tickets.
- **Board:** search, filters for type, priority, label and epic, swimlanes by epic, priority or type, a Card fields menu, adding a ticket in a column, quick view at the side, and a warning colour past 2 tickets in Doing.
  - Filters, grouping, card fields and the chosen view are remembered per project in the browser.
  - Dropping into another swimlane changes that field too. A sub-ticket follows its parent's epic, so dropping it in another epic's lane is refused with a message.
  - The rules for ordering, neighbours, filtered drops and failed moves stay as they are. A drop that changes both column and lane is one save.
  - Keys: arrows move a card, Space opens quick view, M opens its menu, C makes a ticket, `/` searches. They do nothing while typing, and are listed on the board.
- **List:** sortable columns, inline editing, grouping, selecting with Shift, and a bulk bar for status, priority, size, epic, labels and delete. A bulk change of up to 200 tickets is one save, all or nothing, with one undo.
- **Timeline:** epics as rows with their tickets as bars. A ticket with only a due date is a mark on that day. Tickets without dates are listed under their epic. Clicking opens the ticket. Dates are changed on the ticket, not by dragging.
- **Ticket page:** text on the left, a details panel on the right that stays in view, below the text on a phone. "Where I left off" is at the top. Sub-tickets, linked tickets, then notes and history with a filter.
- **Create:** a full page, with the draft kept as today. Drafts saved before this change still open.
- In a ticket's text, `#185` links to the ticket that came from that issue, otherwise to GitHub when the project has a repo. `WAND-12` links to that ticket. The stored text is not changed.

Ctrl K, Today and the evening wrap-up keep working as they do, and Ctrl K also finds a ticket by its issue number, like `#185`.

## GitHub import (phase 4)

**Connecting.** A GitHub App with read access to Issues and Pull requests, and Metadata, which GitHub always requires. Pull requests are not used yet; asking now saves a second approval when PR status is built. Fern uses the person's own access token for the app, so it sees only repos that both the person and the app can reach. The callback checks a one-time state tied to the signed-in person. This is not a way to sign in to Fern, and does not touch account linking.
- Connect, repos and Disconnect are in Settings under Connections. Disconnecting deletes the tokens, and tries to revoke them on GitHub.
- An expired token is renewed quietly. If that fails, the page says to connect again.
- In the desktop app, connecting opens Fern in the browser. Once connected, import works there too.
- Without the app's keys in the environment, the import controls are not shown.

**Choosing.** Pick a repo, then issues: open, closed or all, with search. Pull requests are left out. Issues already in the project are marked and cannot be picked. The repo is matched to the project whose repository link it is; otherwise the owner picks a project or makes one, with name and key suggested.

**What comes over:**
- Title, without a "[Bug]" or "feat:" prefix unless the owner keeps it. Text exactly as written.
- Type, from the labels or that prefix, otherwise Feature. Labels, except those that only said the type, and "triage". Type, status, priority and labels can be changed before importing.
- Open issues go to Backlog unless changed. Closed ones go to Done with their closing date, and those closed as not planned are Won't do.
- Comments become notes with their author and date. Comments by bots are left out. The owner can leave all comments out.
- A comment over the note limit is split into several notes. An issue whose text is over 20,000 characters cannot be picked, and the row says why. Labels past Fern's limits are dropped, and the result says so.

**Importing.** Up to 100 issues at a time, in one save per project, read fresh from GitHub by the server. The browser sends only issue numbers and the choices made. Importing the same issue twice at once makes one ticket. Imported tickets do not go on Today by themselves.

**Undo** is on the result page. It deletes the imported tickets the normal way, keeps any that were changed since, and says how many. Undone issues can be imported again.

**When GitHub fails:** private repo no longer allowed, rate limit, and GitHub being down each get their own plain message. Nothing is half imported.

Issue text is other people's text. It is shown through the same safe Markdown, and assistants are told it is data, as for all stored text.

## Taking data out (phase 4)

- A ticket: Copy as Markdown, with its fields and notes.
- A project: download one Markdown file with every ticket, its fields, links and notes. Deleted tickets are left out.

## Assistants

- `add_ticket` and `update_ticket` take the new fields: type EPIC, URGENT, `parent`, `startDate`, `wontDo`, `issueUrl`, `relatesTo`, and `blockedBy` as a list of numbers.
- `list_tickets` and `get_ticket` return them, with `waitsOn` as a list. `get_ticket` also returns the sub-tickets.
- Notes and history come back separately. An assistant still cannot delete anything or change notes.
- No tool reaches GitHub.
- Before the owner moves everything: check that `/start WAND-12` reads and closes a Fern ticket.

## Testing

- **Upgrade:** existing blockers, activity, links and drafts after the migration, on a copy of real-looking data.
- **Parents and links:** the level rules, loops through several blockers, two people's tickets, deleting and restoring a parent or a blocker.
- **Won't do:** `doneAt`, Today, unblocking, reopening, undo, progress numbers.
- **Board:** today's ordering tests still pass; dropping across column and lane; filtered and grouped drops; keyboard and menu moves.
- **Bulk:** all or nothing, undo, tickets changed or deleted meanwhile, 200 tickets.
- **Leaks:** epics and backlog tickets stay out of tasks, counts, Today and Flow.
- **Saving:** conflict, draft and sign-out tests still pass with the new pages.
- **GitHub:** against a fake GitHub: more than one page of issues, pull requests filtered out, bots, long comments, renewing and refused tokens, rate limit, double import, a wrong state on the callback, another person's connection.
- **By hand:** light and dark, phone width, keyboard only, the desktop app.

## What the owner has to do

- Register the GitHub App and add its id and secret to the environment, before phase 4. The plan will list the exact settings.
- Run the database migrations, as always.

## Left to the builder

File layout, indexes, how board, list and timeline share code, exact wording, menu components, how long history entries are phrased, and how the timeline picks its zoom.

## Calls made for the owner, to check

- Epics stay off the board as cards, and off Today.
- Three levels at most: epic, ticket, sub-ticket.
- Asking GitHub for PR read access now, though it is not used yet.
- Leaving GitHub issues open and unchanged after import.
- "triage" labels dropped on import.
- Notes up to 10,000 characters, and own notes can be edited and deleted.
- Timeline dates are not changed by dragging.
- Backlog keeps its name.
