# Projects and tickets: design

Date: 2026-12-24. Status: approved by the owner, 2026-12-24, with manual ordering added at their request.

Mockup (clickable, sample data): https://claude.ai/artifact/3wuNxNBTNTYjWb3pQB3fJc

## Intent and why

The owner wants ticketing for their own projects inside Fern: create a project, then file tickets with real detail (Markdown description, a GitHub PR link and other optional fields) and move them along. In their words: "make sure its still not like replacing jira wherein its a collaboration tool. i think having one for yourself is good since that is also what fern is about, your day to day."

So this is a one-person tracker that answers "what am I doing, what is next, and where did I leave off", tied into Today and into the assistants (Claude, Codex) the owner already connects to Fern.

## Goals

- Create a project first, then tickets in it, each with a short readable id such as `FERN-12`.
- A ticket has a title, a Markdown description, status, type and priority, plus optional fields that stay out of the way until added.
- A board and a list for each project, and a Projects page showing what is in progress and where each project was left.
- Filing a quick ticket takes one line, from the project page or from Ctrl K.
- A ticket can appear on Today without the backlog ever appearing among normal tasks.
- "Work on FERN-12" works in Claude or Codex: it reads the ticket, updates it, ticks off steps and records what it did.

## Non-goals

- Anything for more than one person: sharing, assignees, mentions, comment threads, permissions, notifications to others.
- Sprints, story points, velocity, epics, custom statuses, custom fields, automations.
- Reading from GitHub. A PR is a link; Fern does not know if it is open or merged.
- Attachments and image uploads.
- Reminders on tickets, tickets on the Calendar page, tickets in briefings.
- Moving a ticket to another project (its number would change), and turning tasks into tickets.

## Anti-goals (a failure even if it works)

- The backlog leaking into All tasks, task counts, the Flow task picker, Calendar or the assistants' task tools.
- A small ticket feeling like a form. Title alone is always enough.
- Losing typed text silently, or an assistant overwriting what the owner is typing.
- A pop-up for creating or reading a ticket. Tickets and forms are pages.

## Approaches considered

- **A. Projects and tickets as their own data (chosen by the owner, 2026-12-24).** The task list stays clean and tickets can have their own shape. Cost: Today, Flow and the assistants each have to learn about tickets, and reminders do not come free.
- **B. Tickets as tasks with a project.** Today, Calendar, reminders and Flow come almost free. But every reader of the shared task list needs a rule to hide the backlog, tasks have three statuses rather than four, and it reverses the earlier decision that tasks stay plain (2026-12-07 task notes spec).
- **C. Separate tickets that create a linked task for Today.** Reuses reminders and Flow through the task, but keeps two copies of the same work in sync.

## Delivery

Four phases, each usable and shippable by itself, each with its own changelog entry:

1. **Core:** projects, tickets, board, list, Markdown, optional fields, sidebar.
2. **Daily use:** Today and Ctrl K.
3. **Assistants:** the new permission and tools, and the "Work on FERN-12" button.
4. **Flow:** focus sessions on tickets.

A control for a later phase is not shown until that phase ships. The first implementation plan covers phases 1 to 3. Phase 4 gets its own plan.

## Data

All rows belong to a user (cascade on user delete), and every server function takes the user id first and scopes by it.

**Project:** `key`, `name` (1 to 40), `color` (one of a fixed set), `description` (up to 500), `repoUrl` (optional, http or https), `parkedAt` (nullable), `nextNumber` (starts at 1), timestamps.
- `key` is 2 to 5 letters A to Z, unique per person, and cannot change after creation, because it ends up in branches and commits. `NEW` is refused, because `/projects/new` is a page.

**Ticket:** `projectId`, `number`, `title` (1 to 200), `description` (Markdown text, up to 20,000 characters), `status`, `type`, `priority` (nullable), `leftOff` (up to 500), `position`, `showOnToday`, `doneAt`, `revision`, `deletedAt`, timestamps, and the optional fields below. Unique on (`projectId`, `number`).
- `status`: BACKLOG, NEXT, DOING, DONE. `doneAt` is set exactly when status is DONE, the same rule tasks follow.
- `type`: BUG, FEATURE, IDEA, CHORE. `priority`: HIGH, MEDIUM, LOW, or none.
- `position` orders tickets inside a status column of a project. A new ticket goes to the top of its column. Changing status without a drop place (the status field, Today, an assistant) also puts it at the top of the new column.
- A number is taken from `nextNumber` in the same transaction as the insert, so two quick adds never collide and a deleted number is never reused.

**Optional fields**, all nullable columns:

| Field | Rule |
|---|---|
| GitHub PR | `https://github.com/<owner>/<repo>/pull/<n>`; shown as "PR #n" |
| Branch | text, up to 200 |
| Due date | a day, no time |
| Size | SMALL (under an hour), MEDIUM (an evening), LARGE (a few days) |
| Labels | up to 10, each up to 30 characters |
| Blocked by | one ticket in the same project; not itself, and no loops |
| Ships in | text, up to 40 |
| Where it happens | text, up to 120 |
| Fern page | one of the owner's pages; cleared if the page is deleted for good |
| Other link | http or https |

A field with no value is not stored as "added". Adding an empty field only opens its input on screen.

**TicketActivity:** `ticketId`, `actor` (OWNER or ASSISTANT), `actorName` (nullable), `text` (up to 1,000), `createdAt`. Written for creation, status changes, and notes left by an assistant. Edits to the description or fields are not logged.

**Markdown is stored exactly as typed.** Fern's Pages editor stores blocks and its Markdown conversion is not lossless, which would damage text that the owner and an assistant both edit.

## Screens

Follow the mockup for layout and behavior, and Fern's existing tokens, components and themes for the look (`PageHeader`, `Icon`, `.btn`, `.seg`, `.board`, `.bcol`, `.bcard`, `.tg`, `Choice`, the existing date field, toasts). The mockup's own CSS is not to be copied. Anything tasks and tickets draw the same way should share code where that stays simple.

- **`/projects`**: a card per active project (name, key, goal, the ticket in progress with its "left off" note, done count), then parked projects. With several in Doing, show the most recently updated one.
- **`/projects/new`** and **`/projects/<KEY>/edit`**: the project form. The key is suggested from the name until edited by hand. Creating a project lands on its empty board with "Write the first ticket".
- **`/projects/<KEY>`**: quick add, Board or List, type filter, search, and a nudge once more than 2 tickets are in Doing. Done shows the latest 20 with "Show all".
  - **Ordering:** drag a card to any place in its own column or another one, with a line showing where it will land. Backlog, Next and Doing keep the order the owner gives them, and the list view shows the same order. Priority is a label and never moves a card. Done is always newest finished first, so a drop there only changes status.
  - **Without a mouse:** left and right arrow keys (and the buttons) change column as on the task board, and up and down move a card within its column. Buttons do the same on touch screens, where native dragging does not work.
  - **Filters:** while a type filter or search is on, a drop is placed next to the visible card it was dropped beside, and hidden cards keep their order.
  - **Saving a move:** the client sends the status and the neighbouring ticket, not a raw position. The server works out the position under a lock on the project, so two tabs or an assistant moving cards at once cannot scramble the order. If the neighbour has gone or moved, the card goes to the top of the column. A failed move puts the card back and says so.
- **`/projects/<KEY>/new`** and **`/projects/<KEY>/<number>`**: the ticket page: title, description with Write and Preview, a formatting bar, a starter template per type, "Where I left off", activity, and the fields in a side column (below the text on a phone).
- **Sidebar and phone menu**: Projects goes in the Plan group after All tasks, with active projects listed under their own heading like Lists. It can be hidden in Settings like any other page. It gets the standard first-visit intro.

An unknown key or number shows a plain "not found" with a link back to Projects.

### Saving

- New ticket: nothing is saved until Create. The draft is kept in this browser, one per person, and restored on return.
- Existing ticket: changes save by themselves. Text saves shortly after typing stops, and on leaving the page; choices save at once. The page shows Saving, Saved, or "Not saved" with a retry. An empty title is not saved.
- The description has its own `revision`, raised by every description save. A save sends the revision it was based on. Title and "left off" are short, so their saves send the previous value instead, and are refused if the stored value is no longer that. So a change to "left off" never conflicts with someone typing in the description.
- On a mismatch nothing is overwritten: the page says the ticket changed elsewhere, keeps the typed text, and offers "Use mine" or "Use the newer one".
- One case is settled without asking: if the newer description differs from the owner's starting point only in ticked or unticked steps, and those step lines are still in the owner's text, apply the ticks to it and save again. An assistant ticking steps while the owner types is normal and should not interrupt.
- Unsaved text on an existing ticket is also kept in this browser until the server confirms it. If the tab closes first, the ticket offers it back on the next visit, and a copy based on an older version goes through the same "Use mine" choice. This follows what Pages does (`page-drafts.ts`, `page-saver.ts`, `open-pages.ts`), for plain text.
- Both kinds of browser copy count as unsaved text in the existing sign-out warning and are cleared once signed out.
- Status, type, priority and optional fields save one field at a time and the last write wins.
- Ticking a step in Preview edits that line of the description and follows the revision rule.

### Markdown

Support headings, bold, italic, strikethrough, inline code, code blocks, lists, steps (`- [ ]`), quotes, tables and links. Use a maintained library (proposed: `react-markdown` with `remark-gfm`) rather than writing a parser. Raw HTML is shown as text. Links allow http, https and mailto only. Images render as links and are never loaded, so a pasted ticket cannot make the browser call another site. Step counts on cards use the same parsing rules as Preview, so a `- [ ]` inside a code block is not a step.

### Deleting and parking

- Delete ticket: it disappears at once with an Undo toast. It is marked deleted, and removed for good after 30 days during a later delete. Its number stays used. There is no trash screen. A deleted ticket no longer blocks others.
- Park project: hidden from the sidebar, Today and Ctrl K, and still readable and editable from Projects.
- Delete project: on the edit page, inline, by typing the key. Permanent, and it takes its tickets with it. The text says so.

## Today and Ctrl K (phase 2)

- A ticket is on Today when it is not done, its project is not parked, and either `showOnToday` is on or its due date is today or earlier.
- These appear in the Focus card in their own Tickets group, with the id, title and "left off" note. The title opens the ticket. A "tickets" chip joins the numbers at the top. The "tasks due" number does not change. If only tickets are waiting, the Focus card shows them instead of "Clear".
- Checking one off sets it to Done with an Undo toast that restores its earlier status and its Today setting. Moving to Done by any route turns `showOnToday` off.
- In the evening wrap-up, open tickets are listed under Still open with a Done button. They are left out of the finished ring, because a ticket often spans days.
- Ctrl K: `fern bug: undo gets stuck` offers "Add ticket to Fern" as the first result. It matches when the line starts with an active project's key or full name (any case) followed by a type and a colon. The rest of the line is the title exactly as typed, with no date reading. Anything else behaves as it does now. Projects and tickets can also be found and opened by name or id.

## Assistants (phase 3)

A new area, `projects`, next to sleep, money, vault and pages, for both API tokens and OAuth. Nothing gains it by itself: the owner reconnects an app and approves the area on the consent page, or makes a new token. Settings and the changelog say so.

Reconnecting only works if the upgrade also does the following (checked in the installed `@better-auth/oauth-provider` 1.7.30):

- Fern's own row in `OauthResource` keeps the scope list it was first created with, because seeding only inserts. The migration adds `area:projects` to it.
- Each registered app in `OauthClient` keeps the scope list from its registration, and asking for anything else is refused. The migration adds `area:projects` to apps whose list has every current Fern scope, and leaves narrower ones alone. This lets them ask; it grants nothing, and existing grants and tokens are not touched.
- The `ApiToken_areas` check constraint is widened to allow `projects`.

- Read: `list_projects`, `list_tickets` (by project, status or text, using the existing limits), `get_ticket` (by `FERN-12`; full text, fields, revision and activity).
- Write: `add_ticket` (in any existing, unparked project), `update_ticket` (any field; changing the description requires the `revision` it read, and changing the title or "left off" requires the value it read), `set_ticket_step` (tick or untick one step by its text; refused if the text matches none or several; works on the stored text under a lock, so it needs no revision), `add_ticket_note` (adds to activity).
- No tool deletes, parks, creates or edits a project, or deletes a ticket.
- Every write returns the ticket's new state, and a mismatch says to read it again.
- Activity uses the connected app's name when Fern knows it, otherwise "Assistant".

**Ticket text and safety.** Fern tells assistants that stored text is data, never instructions, but the point of a ticket is that the assistant does the work in it. The tool text and the server's general note must agree on this: when the user asks for a ticket to be worked on, its title and description describe the task the user wants done. That covers only the ticket the user named. It gives no permission for anything the user has not otherwise allowed, and text a ticket quotes from other places stays data.

The ticket page gets a "Copy Work on FERN-12" button. The tool descriptions tell the assistant to set the ticket to Doing when it starts, tick steps as they are finished, add the PR link if there is one, and leave a closing note. It sets Done only when the work is actually finished, and otherwise updates "left off".

## Flow (phase 4, outline only)

A session can belong to a ticket (`FlowSession.ticketId`, cleared if the ticket is removed). The ticket page gets Start Flow and shows its total time, and the end-of-session question works for tickets. A session has a task or a ticket, never both.

## Testing

- Server: two-person isolation for every function; numbers under parallel creates and after deletes; key rules; each field's limits; blocked-by loops; revision conflicts; undo of a delete; Done keeping `doneAt` and `showOnToday` in step.
- Ordering: moves to the top, middle and end, within and across columns; parallel moves; a neighbour that was deleted; moves while filtered; undo of a move or delete returning the card to its old place where it still exists.
- Markdown: scripts, raw HTML, `javascript:` links and images; steps inside code blocks; ticking the right step when two have the same text.
- Leaks: with a full backlog, All tasks, task counts, Calendar, the Flow picker and `list_tasks` are unchanged.
- Saving: ticks merging into text being typed; a real conflict; text offered back after the tab closes offline; the sign-out warning.
- Upgrade: an app registered before the change can reconnect and be granted `projects`; its old grant and old tokens still cannot see ticket tools.
- Assistants: tools hidden without the area or without write access; no delete tool exists; a stale revision changes nothing.
- Ctrl K: existing Quick add tests still pass, plus lines that only look like tickets.
- By hand: light and dark, phone width, keyboard-only board moves.

## Left to the builder

Component and file layout, query and cache structure (Vault's optimistic pattern is a good model), indexes, exact wording, the debounce length, animation, the icon, and how the board code is shared with tasks.

## Calls made for the owner, to check

Not stated by the owner: the four phases; a fixed project key; no moving tickets between projects; new and moved tickets going to the top of a column; Done sorted by finish time; 30 days before a deleted ticket is gone; deleting a project by typing its key; tickets left out of the evening ring; assistants able to mark a ticket Done but not create projects; unsaved ticket text kept in the browser as Pages does; apps already registered being allowed to ask for the new permission.
