# Projects redesign, phase 1: fields and ticket page. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give tickets the richer fields (epics, sub-tickets, start date, Urgent, Won't do, several blockers, related tickets, own notes, history) and the new ticket page, for the owner and for assistants.

**Architecture:** Extend today's `Ticket` tables and server functions; every write still goes through `lockProject`. Rules that need no database are pure functions in `src/lib/fern`. The ticket page gets a new layout around the existing `TicketEditor`, `TypedField` and `writeInOrder`, which are not rewritten.

**Tech Stack:** Next.js 16.5, React 19.3, Prisma 7 on Postgres, React Query 5, zod 4, Base UI popovers, Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-projects-redesign-design.md`. Read it first. Mockup (look and behavior, not code): https://claude.ai/artifact/FN3dpjUcAW257WtU4UGYVV, routes `#/t/WAND-1` and `#/p/WAND/new`.

Phases 2 (Projects page, board), 3 (list, timeline) and 4 (GitHub import, export) get their own plans.

## Global Constraints

- **Database safety:** `.env` points at a real database, and `prisma.config.ts` reads `DIRECT_URL` first. Migrate only local `fern_test`: export `DATABASE_URL` and `DIRECT_URL` from `.env.test`, stop unless the host is `localhost` and the database is `fern_test`, then `npx prisma migrate deploy`. Never run `prisma migrate dev`. Migration SQL is written by hand. Browser checks that write use the same two variables.
- Read the relevant guide in `node_modules/next/dist/docs/` before touching routes.
- Every server function takes `userId` first and scopes every query by it. Another person's id behaves like a missing one.
- Errors thrown in `src/server` are one plain sentence, because assistants and toasts show them.
- Limits: 20 links per ticket; notes 10,000 characters; three levels (epic, ticket, sub-ticket). All limits in `TICKET_LIMITS` not named here stay.
- No dialogs. Popovers and inline forms only.
- Controls for later phases are not shown: no import, swimlanes, timeline or quick view.
- Fern's tokens and components; check light and dark and 390 px wide. Match the mockup's density.
- User-facing text is short and plain.
- Commits have no attribution lines (a hook rejects them). Do not push.
- **Gate for every task:** `npx tsc --noEmit`, `npx eslint <changed files>` and the task's test files, started together in one call. Database test files share one database, so run them in a single vitest process; unit tests can run beside it.
- **Known before this work:** `src/components/fern/app/sign-out.test.ts` fails under `vitest.unit.config.ts` because it needs `DATABASE_URL`. It is not part of this plan.

## Review Focus

1. **A draft or an open tab from before this change** holds `blockedBy: 12`. The draft opens with FERN-12 as its blocker (Task 2).
2. **Restoring a deleted parent after its children moved on.** The links that still fit come back and the others are dropped, never a fourth level (Task 4).
3. **Undoing a move out of Done** of a Won't do ticket brings back Won't do and its finish time (Tasks 3 and 6).
4. **An assistant without Pages permission** must not learn a page's title from the history (Task 5).
5. **Text like "UTF-8" or "#1 priority"** in a description must not become a ticket link (Task 9).

## File Structure

| File | Responsibility |
|---|---|
| `prisma/migrations/20261225090000_ticket_enums`, `20261225100000_ticket_fields` | Enum values; then columns, links, checks, moved data |
| `src/lib/fern/tickets.ts` | Types, limits, schemas (modify) |
| `src/lib/fern/ticket-parent.ts` | Parent rules, pure |
| `src/lib/fern/ticket-history.ts` | The sentence for each changed field, pure |
| `src/server/ticket-links.ts` | Parents, blockers and related tickets: checking, writing, mending on restore |
| `src/server/tickets.ts` | Uses both (modify) |
| `src/server/ticket-notes.ts` | Adding, editing and deleting notes |
| `src/components/fern/app/projects/pick-list.tsx` | Searchable popover, one or many choices |
| `.../ticket-fields.tsx` | Details panel in groups (modify) |
| `.../typed-field.tsx` | `TypedField`, moved out of `ticket-fields.tsx` unchanged in behavior |
| `.../ticket-relations.tsx` | Sub-tickets and linked tickets |
| `.../ticket-activity.tsx` | Notes and history |
| `.../new-ticket-page.tsx` | `NewTicketPage`, moved out of `ticket-page.tsx` |
| `src/lib/fern/ticket-refs.ts` | Finding `#185` and `WAND-12` in Markdown |

---

### Task 1: Tables

**Files:** Modify `prisma/schema.prisma`; create the two migrations; test `src/server/projects-constraints.test.ts`, create `src/server/ticket-upgrade.test.ts`.

**Produces:** columns `Ticket.color`, `parentId` (relation `parent`/`children`, `onDelete: SetNull`), `startDate @db.Date`, `wontDo Boolean @default(false)`, `issueUrl`; model `TicketLink { id, fromId, toId, kind }` with relations `Ticket.linksFrom`/`linksTo`, both cascading, `@@unique([fromId, toId, kind])`, `@@index([toId])`; enums `TicketLinkKind { BLOCKS RELATES }`, `TicketActivityKind { HISTORY NOTE }`; `TicketActivity.kind`, `editedAt`. **BLOCKS reads "from blocks to". RELATES is stored with the smaller id in `fromId`.**

- [ ] **Step 1: Failing constraint tests** in `projects-constraints.test.ts`: refused by the database are `wontDo` on a ticket that is not DONE; `color` on a type other than EPIC; `startDate` after `dueDate`; `parentId` equal to `id`; a link from a ticket to itself; the same link twice; activity text of 10,001 characters. Allowed: 10,000. Deleting a parent row sets `parentId` null; deleting a ticket row deletes its links. Replace the old 1,000 character test.
- [ ] **Step 2:** Run it. Expected: FAIL, unknown fields.
- [ ] **Step 3: First migration:** `ALTER TYPE "TicketType" ADD VALUE 'EPIC'`; `ALTER TYPE "TicketPriority" ADD VALUE 'URGENT' BEFORE 'HIGH'`; create the two new enums. Nothing else, because Postgres cannot use a new value in the transaction that adds it.
- [ ] **Step 4: Second migration:** columns, table, indexes (`parentId`, `toId`), the checks above, and `issueUrl` at most 2,000 characters. Then move the data:

```sql
INSERT INTO "TicketLink" ("id", "fromId", "toId", "kind")
  SELECT gen_random_uuid()::text, "blockedById", "id", 'BLOCKS' FROM "Ticket" WHERE "blockedById" IS NOT NULL;
UPDATE "Ticket" SET "issueUrl" = rtrim("linkUrl", '/'), "linkUrl" = NULL
  WHERE "linkUrl" ~ '^https://github\.com/[^/?#]+/[^/?#]+/issues/[1-9][0-9]*/?$';
UPDATE "TicketActivity" SET "kind" = 'NOTE'
  WHERE NOT ("text" = 'Created' OR "text" IN ('Moved to Backlog', 'Moved to Next', 'Moved to Doing', 'Moved to Done'));
```

  `kind` defaults to `HISTORY`. A link to one comment (`#issuecomment-…`) stays in `linkUrl`, so nothing is cut off. `blockedById` stays in the table and in `schema.prisma` with the comment "Unused since 2026-12-25; kept for one release so a running older version does not break."
- [ ] **Step 5: Upgrade test.** `ticket-upgrade.test.ts` reads the three data statements out of the migration file (between `-- data:start` and `-- data:end`), inserts rows in the old shape with raw SQL, runs them, and expects: one BLOCKS link from blocker to blocked; an issue link moved without its trailing slash; a pull link and an `#issuecomment` link left in `linkUrl`; "Moved to Doing" HISTORY and "Moved to a new branch" NOTE.
- [ ] **Step 6:** Apply to `fern_test` as in Global Constraints, `npx prisma generate`, `npx prisma validate`. Run both test files. Expected: PASS.
- [ ] **Step 7:** Commit `feat(projects): add tables for epics, links and notes`.

### Task 2: Types, rules and drafts

**Files:** Modify `src/lib/fern/tickets.ts`, `ticket-fields.ts`, `ticket-drafts.ts`, `new-ticket.ts`, `quick-ticket.ts`, `ticket-view.ts`; create `ticket-parent.ts`, `ticket-history.ts`; tests beside each.

**Produces:**

```ts
type TicketType = "BUG" | "FEATURE" | "IDEA" | "CHORE" | "EPIC";
type TicketPriority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";
type TicketFields = { /* as today, except: */ blockedBy: number[]; relatesTo: number[]; parent: number | null; startDate: string | null; issueUrl: string | null };
type TicketCard = TicketFields & { /* as today, except: */ waitsOn: number[]; wontDo: boolean; color: string | null };
type TicketNoteView = { id: string; actor: "OWNER" | "ASSISTANT"; actorName: string | null; text: string; createdAt: string; editedAt: string | null };
type TicketHistoryView = Omit<TicketNoteView, "editedAt">;
// TicketDetail: `activity` is replaced by notes: TicketNoteView[]; history: TicketHistoryView[]; blocks: number[];
//   subTickets: { number: number; title: string; status: TicketStatus; wontDo: boolean }[]
const WORK_TYPES: typeof TYPES;                       // TYPES without EPIC, for quick add and the type filter
const issueNumber: (url: string) => number | null;    // like prNumber
// ticket-parent.ts
type ParentSelf = { number: number | null; type: TicketType; hasChildren: boolean };
type ParentTo = { number: number; type: TicketType; parentType: TicketType | null };
function parentRefusal(self: ParentSelf, parent: ParentTo): string | null;
// ticket-history.ts
type Tracked = Pick<TicketCard, "type" | "priority" | "size" | "parent" | "labels" | "startDate" | "dueDate" | "shipsIn" | "environment" | "branch" | "prUrl" | "issueUrl" | "linkUrl" | "blockedBy" | "relatesTo">;
function historyOf(key: string, before: Tracked, after: Tracked): string[];
```

`TICKET_LIMITS.activity` becomes 10000 and `links: 20` is added. Patch and input schemas gain `startDate`, `issueUrl`, `parent`, `relatesTo`, `blockedBy` as a list, and `color` (one of `PROJECT_COLORS` or null); the input schema also gains `wontDo`. Lists of numbers drop repeats and hold at most 20.

- [ ] **Step 1: Failing tests**
  - `parentRefusal`: an epic under anything gives "An epic cannot have a parent"; itself gives "A ticket cannot be its own parent"; a parent that is a sub-ticket gives "A sub-ticket cannot have sub-tickets of its own"; a ticket with sub-tickets under a ticket gives "A ticket with sub-tickets can only go under an epic"; null for a ticket under an epic, under a parentless ticket, and under a ticket that is in an epic.
  - `historyOf`: `Priority changed from High to Urgent`; `Due date set to Jan 3, 2027`; `Size removed`; `Labels changed from ui to ui, sync`; `Epic or parent set to FERN-4`; `Blocked by FERN-2 added`; `Related to FERN-9 removed`; `Pull request set to #12`; `GitHub issue set to #185`; `Version changed from 1.2 to 1.3`; nothing for equal values.
  - Schemas: `issueUrl` takes `https://github.com/a/b/issues/7` and refuses a pull link with "A GitHub issue link looks like https://github.com/owner/repo/issues/1"; `startDate` after `dueDate` in one input is refused with "The start date is after the due date".
  - Drafts: a stored draft with `blockedBy: 12` reads as `[12]`, with `blockedBy: null` as no field; `EPIC`, `URGENT`, `startDate`, `parent` and `relatesTo` survive a round trip; damaged values are dropped.
  - Moving a draft to another project drops `blockedBy`, `relatesTo` and `parent`.
  - `quickAdd("epic: x")` is an idea titled "epic: x", so a one-line ticket never becomes an epic that the board hides.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `FIELDS` labels: GitHub PR → "Pull request", Ships in → "Version", Where it happens → "Environment", plus "Start date", "GitHub issue", "Epic or parent", "Relates to". `TEMPLATES.EPIC` is `"## Goal\n\n\n## In scope\n- \n"`. `blockerOptions` is replaced by `linkOptions(tickets, self, chosen: number[]): { value: number; label: string; done: boolean }[]`: open tickets and those already chosen, never itself.
- [ ] **Step 4:** Run the unit tests. Expected: PASS. The type check still fails in `src/server` and `src/components`; Tasks 3 to 8 clear it, so check only this task's files here.
- [ ] **Step 5:** Commit `feat(projects): add rules for epics, parents and history`.

### Task 3: Status, Won't do and counts on the server

**Files:** Modify `src/server/tickets.ts`, `src/server/projects.ts`; tests beside them.

**Produces:** `moveSchema` with `wontDo?: boolean`; `moveTicket(userId, ref, to: { status; place?; doneAt?; wontDo? }, actor?)`; `log(tx, ticketId, actor, text, kind: "HISTORY" | "NOTE" = "HISTORY")`, exported.

- [ ] **Step 1: Failing tests**
  - Moving to DONE with `wontDo: true` stores both, logs "Closed as Won't do" and takes the ticket off Today. `wontDo: true` with another status is refused with "Only a ticket in Done can be Won't do".
  - Done to Won't do and back keeps `doneAt` and logs each change. Moving out of Done clears it.
  - Dragging a Won't do ticket within Done, with no `wontDo` sent, keeps it.
  - Moving back to DONE with the old `doneAt` and `wontDo: true` restores both.
  - A ticket blocked by a Won't do ticket waits on nothing.
  - An epic is never on Today, whatever its due date or `showOnToday`; changing a ticket to EPIC turns `showOnToday` off.
  - `listProjects` leaves epics out of `open`, `doing`, `done`, `total` and `current`, and Won't do out of `done` and `total`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. In `applyMove`, an undefined `wontDo` means "keep it if the ticket was and stays Done, otherwise false", and a changed `wontDo` counts as a change for the early return.
- [ ] **Step 4:** Run. Expected: PASS for the new tests; tests about links wait for Task 4.
- [ ] **Step 5:** Commit `feat(projects): close tickets as Won't do and keep epics out of counts`.

### Task 4: Parents, blockers and related tickets on the server

**Files:** Create `src/server/ticket-links.ts` and its test; modify `src/server/tickets.ts` and its test.

**Produces:**

```ts
type LinkPatch = { parent?: number | null; blockedBy?: number[]; relatesTo?: number[] };
/** After the ticket row exists, inside the project lock. `type` is the type it will have. */
function applyLinks(tx: Tx, userId: string, ticket: { id: string; number: number; projectId: string }, type: TicketType, patch: LinkPatch): Promise<void>;
/** For a restored ticket: drops parent links, its own and its children's, that the rules no longer allow. */
function mendParents(tx: Tx, userId: string, ticketId: string): Promise<void>;
```

- [ ] **Step 1: Failing tests**
  - Each `parentRefusal` sentence reaches the caller of `patchTicket` and `createTicket`, and nothing changes.
  - `{ type: "EPIC", parent: null }` in one patch works on a ticket with a parent; `{ type: "EPIC" }` alone is refused with "Remove its parent first". An epic with tickets refuses another type with "Move its tickets out of this epic first".
  - A new epic gets a color when none is sent; leaving EPIC clears it; `color` on another type is refused with "Only an epic has a color".
  - `blockedBy: [2, 3]` waits on both, then on 3 once 2 is done. Loops are refused through any path (1←2←3, and 1 blocked by 2 and 4 where 4 is blocked by 1), and still counting deleted tickets.
  - `relatesTo` set on one ticket is read on both; clearing it on the other side removes it for both; it makes no loop error.
  - A replaced list keeps the links to deleted tickets, so restoring one brings its link back.
  - A 21st link is refused with "A ticket can have at most 20 links", on either end.
  - A number that is missing, deleted, or in another person's project is refused with "No ticket with that number in this project".
  - A `startDate` later than the stored `dueDate` is refused with "The start date is after the due date".
  - Restore: with sub-ticket C of P, delete P: C reads no parent; restore P: C is its sub-ticket again. If C got its own sub-ticket D meanwhile, restoring P leaves C without a parent and D under C. If P's epic became a feature meanwhile, P comes back without a parent.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Reads show only live tickets on the other end, in number order. `refuseLoop` walks all BLOCKS links of the project from one query. `mendParents` checks the ticket's own parent first, then its children, each with `parentRefusal`.
- [ ] **Step 4:** Run both files. Expected: PASS, with the earlier blocker tests changed only from a number to a list.
- [ ] **Step 5:** Commit `feat(projects): link tickets to epics, sub-tickets and each other`.

### Task 5: History and notes on the server

**Files:** Create `src/server/ticket-notes.ts` and its test; modify `src/server/tickets.ts`, `src/app/actions/tickets.ts` and tests.

**Produces:**

```ts
addTicketNote(userId, ref: ExactTicket, text: string, actor: Actor): Promise<TicketDetail>;   // moved here
editTicketNote(userId, ref: ExactTicket, noteId: string, input: { text: string; previous: string }): Promise<TicketDetail>;
deleteTicketNote(userId, ref: ExactTicket, noteId: string): Promise<TicketDetail>;
// actions, same results wrapped as { ok: true, ticket } | Rejected
addNote(ref, text); editNote(ref, noteId, input); removeNote(ref, noteId);
```

- [ ] **Step 1: Failing tests**
  - A patch of priority and due date writes two history rows under who did it; a patch that changes nothing writes none; a refused patch writes none.
  - Linking a Fern page writes no history, so its title cannot reach an assistant without the Pages permission.
  - `findTickets` with `#185` finds the ticket whose `issueUrl` ends in `/issues/185`, first.
  - The owner edits a note and `editedAt` is set. A stale `previous` is refused with "That note changed since you opened it". An assistant's note, a history row, and another person's or another ticket's note are refused with "That note cannot be changed".
  - A note of 10,000 characters is stored exactly; 10,001 is refused. Notes and history come back apart, each oldest first.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement: `applyPatch` reads the tracked fields before and after inside the transaction and logs `historyOf`.
- [ ] **Step 4:** Run the server and action tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(projects): record field changes and let the owner keep notes`.

### Task 6: Browser writes

**Files:** Modify `src/components/fern/hooks/tickets.ts` and its test, `ticket-bits.tsx`, `ticket-board.tsx`, `ticket-list.tsx`, `project-page.tsx`, `today-tickets.tsx`, `src/lib/fern/ticket-view.ts` and tests.

**Produces:** from `useTicket`: `move(ticket, { status, place?, wontDo? })`, `addNote(ticket, text): Promise<{ ok: true } | Failed>`, `editNote(ticket, noteId, { text, previous })`, `removeNote(ticket, noteId)`; `placeCard(cards, id, status, place, wontDo?)`.

- [ ] **Step 1: Failing tests**
  - Undo after moving a Won't do ticket out of Done sends `wontDo: true` with the old `doneAt`.
  - After `patch` with `relatesTo` or `blockedBy`, the cards on the other end are read again once writes settle.
  - A shown `blockedBy` change keeps in `waitsOn` only numbers whose card is not done.
  - `boardTickets(tickets)` leaves out epics; the Doing nudge does not count them.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Today's board and list keep their look until phases 2 and 3, with these changes only: epics are off the board but in the list; Won't do is struck through with a "Won't do" mark; "Waits on" names each blocker; Urgent is marked like High; the type filter and quick add use `WORK_TYPES`.
- [ ] **Step 4:** Run; `npx tsc --noEmit` may now fail only in `ticket-fields.tsx`, `ticket-page.tsx` and `src/mcp`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(projects): show Won't do and several blockers on the board`.

### Task 7: Assistant tools

**Files:** Modify `src/mcp/ticket-tools.ts` and its test, `src/app/api/mcp/route.test.ts`, `docs/mcp.md`.

- [ ] **Step 1: Failing tests**
  - `add_ticket` takes `type: "EPIC"`, `parent`, `startDate`, `issueUrl`, `relatesTo` and a `blockedBy` list.
  - `update_ticket` with `wontDo: true` and `status: "DONE"` closes it as Won't do; `wontDo: true` on an open ticket without a status is refused with "Only a ticket in Done can be Won't do", and nothing else in that call is saved.
  - `get_ticket` returns `notes`, `history`, `blocks`, `subTickets` and `waitsOn` as a list, and no `activity`.
  - Without the Pages permission nothing in the answer holds the linked page's id or title.
  - There is still no tool that deletes a ticket or edits a note.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `TicketChange` gains `wontDo?: boolean`, applied with the status. Descriptions: `parent` is "The number of its epic, or of the ticket it is a part of"; `blockedBy` is "The numbers of all tickets in the same project that have to be done first; replaces the list". `get_ticket` says "notes and history" where it says "activity".
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(mcp): give assistants the new ticket fields`.

### Task 8: Details panel

**Files:** Create `pick-list.tsx`, `typed-field.tsx`; modify `ticket-fields.tsx`, `ticket.css`; tests in `ticket-page.test.ts` and new `pick-list.test.ts`.

**Produces:**

```tsx
<PickList<T extends string | number> label id value: T[] options={{ value: T; label: string; hint?: string; mark?: ReactNode }[]} many? canAdd? onChange: (value: T[]) => void />
function pickRows(options, query, value, canAdd): { rows; add: string | null }   // pure, tested
```

- [ ] **Step 1: Failing tests** for `pickRows`: matches code and title in any case; chosen ones first; offers "Add “sync”" only when `canAdd` and no option has that name. Render tests: an epic shows no Size, Epic or parent, or Show on Today row, and shows its color; `linkUrl` shows only when set; an existing ticket shows every other row even when empty.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Move `TypedField` to its own file with no change in behavior; its tests must pass before going on.
- [ ] **Step 4:** Build the panel with the mockup's groups: Details (status, type, priority, size, epic or parent, labels, color for an epic), Planning (start, due, version, environment, Show on Today), Development (branch, pull request, GitHub issue), In Fern (page), then Other link when set, or "Add a link". Each row is a label and a flat control: `Choice`, `DateChoice`, `PickList` or `TypedField`. An empty one reads "None" in quiet text. Status offers the four statuses and Won't do. Labels offer the project's own labels and can add one. Below: created and updated times.
- [ ] **Step 5:** Run; check by keyboard that a popover opens, filters, picks, closes with Escape and gives focus back. Expected: PASS.
- [ ] **Step 6:** Commit `feat(projects): edit every ticket field in one panel`.

### Task 9: Ticket page

**Files:** Create `ticket-relations.tsx`, `ticket-activity.tsx`, `src/lib/fern/ticket-refs.ts` and tests; modify `ticket-page.tsx`, `markdown-preview.tsx`, `markdown-field.tsx`, `ticket.css`, `src/components/fern/store.tsx` and `overlays.tsx` only if `#185` in Ctrl K does not already reach `searchTickets`.

**Produces:**

```ts
type Refs = { keys: string[]; repoUrl: string | null; issues: Map<number, TicketRef> };
function linkRefs(text: string, refs: Refs): ({ text: string } | { text: string; href: string })[];
```

- [ ] **Step 1: Failing tests** for `linkRefs`, with keys `["WAND"]`, repo `https://github.com/a/b` and issue 185 known as WAND-3: "see #185" links to `/projects/WAND/3`; "#9" links to `https://github.com/a/b/issues/9`; with no repo it stays text; "WAND-12" links to `/projects/WAND/12`; "UTF-8", "a#185" and "#1st" stay text. In the preview, nothing changes inside code or an existing link, "#1 priority" in a project without a repo stays text, and the stored source is untouched.
- [ ] **Step 2: Failing tests** for the page: "Where I left off" comes before the description and is absent on an epic; adding a sub-ticket sends `parent` and, under a ticket, the parent's type (under an epic, Feature); a sub-ticket's page has no add button; the links section groups Blocked by, Blocks and Relates to, and removing from Blocks edits the other ticket; progress leaves out Won't do.
- [ ] **Step 3: Failing tests** for activity: the filter shows All, Notes and History, newest first; only the owner's notes have Edit and Delete; Delete asks inline with "Delete this note?" and Delete or Keep; a note that failed to save keeps its text; while a note is typed and unsaved, sign-out and closing the tab ask first, through `trackOpenPage` as `TypedField` does.
- [ ] **Step 4:** Run. Expected: FAIL.
- [ ] **Step 5:** Implement to the mockup: status, blocked mark, Copy “Work on …”, and a "…" menu (Show on Today, Copy ticket key, Close as Won't do, Delete); title; left off; description with step progress; sub-tickets or, for an epic, its tickets; linked tickets; notes and history. Notes are drawn with `MarkdownPreview`. The panel is beside the text and sticky from 900 px, below it when narrower. The conflict, offer, gone and saving code in `OpenTicket` stays as it is, and its tests pass unchanged except for markup.
- [ ] **Step 6:** Run. Expected: PASS.
- [ ] **Step 7:** Commit `feat(projects): redesign the ticket page`.

### Task 10: Create page, changelog and the whole check

**Files:** Create `new-ticket-page.tsx`; modify `ticket-page.tsx`, the `new` route, `ticket.css`, `src/components/fern/landing/changelog.tsx`.

- [ ] **Step 1: Failing tests:** type buttons for all five types; picking Epic drops parent, size and Show on Today from the draft; choosing "Create another" clears the title and text, keeps the fields and focuses the title; a draft made before this change still opens.
- [ ] **Step 2:** Run, expect FAIL; implement with the panel from Task 8; run, expect PASS.
- [ ] **Step 3: Changelog** entry at the top of `LOG`, titled "Richer tickets": epics and sub-tickets; start dates, Urgent and Won't do; several blockers and related tickets; your own notes and a history of changes; the new ticket page; Claude and Codex can use the new fields, and apps already connected may have to reconnect to see them only if that is confirmed in Step 5.
- [ ] **Step 4: Full suite,** in one call as parallel jobs: three unit shards (`--shard=1/3` to `3/3`), the database tests in one process, `tsc`, `eslint`, then `npx next build` after they finish. Expected: all pass except the known `sign-out.test.ts` failure in the unit config, which passes in the full config.
- [ ] **Step 5: In a browser** against `fern_test`: light, dark and 390 px; keyboard only; two tabs editing one description; a blocked ticket freed by Won't do; deleting and restoring an epic; an MCP client connected before the change listing tools again.
- [ ] **Step 6:** Commit `feat(projects): redesign the new ticket page`.

**Going live:** Vercel's production build runs the migrations by itself (`vercel-build`), so merging applies them. Before merging, take a database backup or branch.
