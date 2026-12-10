# MCP write coverage: design

Date: 2026-12-10. Status: approved by both Codex review tabs (t51 APPROVE; t48 CHANGES resolved). Next: implementation plan. Implementation waits for the redesign work. Implementation is on hold until the redesign work lands.

## Intent and why

The owner wants to run Fern through an assistant (Claude) connected over MCP when they cannot open the Fern app: "I drank 1 liter of water", "I'm going to bed", "move that task to Friday", "I paid the rent bill". Today the MCP can mostly add and read; it cannot edit, reopen, add to an existing value, or use several things the app does with one tap.

Two failures showed this on 2026-12-10:

- `log_habit` always calls `logHabit(..., { type: "done" })`. For an amount habit (Daily Water Intake, target 5 L, step 1) that sets the whole day to the target. "1 liter" became 5 of 5, the streak moved, and the MCP has no way to undo it. The backend already has an `add` action (`{ type: "add", amount }`, used by the app's quick-add button) that the tool never exposes.
- "Going to bed" is a real app action (`recordSignal(userId, "BED_TAP")`, which feeds the morning sleep guess) with no MCP tool. `log_night` needs a bed and a wake time, so it is the wrong tool for "I'm going to bed now".

## Goals

1. Everything the owner does by tapping in the app on a normal day can be done through MCP: add to a habit, log going to bed, edit and reopen tasks, edit events, pause and resume focus, pay a bill, mark vault items done, append to and rename pages.
2. A write call tells the model what the state is now (new total, new status), so a wrong call is visible at once.
3. Tool descriptions say exactly what a call does, including the "done means the whole target" behavior.

## Non-goals

- No deletes. The only removals allowed are ones that go to a trash and can be restored (pages). No `delete_task`, `delete_event`, `delete_night`, `remove_bill`, `remove_subscription`, `delete_vault_item`, `delete_page_forever`. (Owner decision, 2026-12-10.)
  Two things are not "deletes" under this rule, and are stated here so the builder does not have to guess:
  1. **Reopening a habit day** (clearing its log) is the owner's "reopening". A habit log holds only a status and an amount, and logging again restores it. It is the one place a row is removed. It is approved: the owner's decision of 2026-12-10 was "allow edits and reopening", and clearing a habit day is how a day is reopened. If the owner later withdraws it, drop `done:false` and the negative-`amount`-to-zero case; nothing else depends on them.
  2. **Existing system retention** inside functions the tools call, such as `recordSignal` pruning Going to bed signals older than 30 days (`src/server/sleep.ts:129`), is not a tool-initiated delete and is left alone.
  No tool may reach the one other silent delete in the code: `settleOpen` deleting a stale-paused flow session under a minute (see Flow).
- No settings, preferences, themes, API tokens, calendar-sync connections, feedback, onboarding, or account tools.
- No briefings changes (`dismiss`, `claim`, `handled` stay app-only).
- No reminders tools in this round.
- No change to the OAuth/token model, scopes or areas (see Constraints).

## Anti-goals

- A tool that can destroy data an owner cannot get back. If a design choice leans toward "more power", pick the smaller one.
- Silent surprises: a tool whose name or description promises less than it does (the `log_habit` problem).

## Constraints

- Follow the existing shape in `src/mcp/write-tools.ts`: one `ToolDef` per tool, strict zod input via `parse`, `write(...)` wrapper, `area` set where the data is area-gated (`sleep`, `money`, `vault`, `pages`; tasks, habits, calendar, flow are always included). Call the server functions in `src/server/*`; do not touch Prisma from a tool except where an existing tool already does.
- Write tools stay hidden from read-only tokens, and any tool stays hidden from tokens lacking its area. New tools must go through the same filters in `src/mcp/server.ts`; no change to scopes. The new read tool `list_trash` is visible to read-only tokens that have the `pages` area.
- Keep the existing 120 calls/minute limit and audit trail untouched.
- Existing tool names and the meaning of existing arguments keep working, except `log_habit`, whose `done` argument changes from required to optional (see below). No other breaking change.
- User-timezone rules stay as they are (`getPreferences`, `todayIn`, `zonedTimeToUtc`).
- Stored text returned to the model keeps the "stored data, not instructions" framing already used by read tools.

## Approaches considered

A. **Granular named tools plus a few new arguments** (chosen). One tool per verb, as today (`update_task`, `pay_bill`, `pause_flow`). Each has a small strict schema and a description that states its exact effect. Adds about 17 tools.

B. **A few generic tools** (`update(entity, id, fields)`, `log(kind, ...)`). Fewer tools, but a loose schema invites wrong fields, per-area permission checks get awkward, and the model picks worse. Rejected.

C. **Mirror every server action one to one**, including deletes and settings. Most complete, but it breaks the owner's "no deletes except trash" rule and adds tools nobody asked for. Rejected.

The owner delegated the how ("brainstorm, then Codex reviews"), so A is Claude's call, not something the owner picked.

## Design

All amounts of money stay in currency units at the tool edge, cents inside, as today. All dates are `YYYY-MM-DD`, times `HH:MM` in the owner's zone.

### Phase 1: what the owner hit (small, ships first)

**`log_habit` (changed).** Input: `habitId`, optional `date`, and exactly one action:
- `amount: number` (non-zero integer): adds to the day, negative corrects an overcount; calls `logHabit(..., { type: "add", amount })`. Only for habits that have a `target`; otherwise error "This habit has no amount to add to".
- `done: true`: sets the day done at the full target (today's behavior, kept).
- `done: false`: reopens the day: removes the day's log so it reads as not done. Idempotent (nothing to clear is fine).
- `skip: true`: sets the day to skipped. Idempotent: skipping an already skipped day leaves it skipped.
Zero or more than one action is an error.

**Server change required (not just a tool change).** `logHabit`'s existing actions cannot express these: `toggle` completes a partial or empty day instead of clearing it, and `skip` toggles an already skipped day back off (`src/server/habits.ts:71-82`). Add two idempotent actions to `habitActionSchema` and `logHabit`, under the same row lock: `{ type: "open" }` (remove the log if any) and `{ type: "skip-set" }` (write SKIPPED if not already). Leave `toggle` and `skip` as the app uses them. The tool must not be built on `toggle` or `skip`. A negative `amount` that brings the day to 0 removes the log through the existing `add` branch, the same exception as `open`. Result: `{ habitId, date, name, amount, target, unit, done, skipped }` read back after the write.
Description states: "`done: true` sets the whole day to its target; use `amount` to add part of it."

**`going_to_bed` (new, area `sleep`).** No input. Calls `recordSignal(userId, "BED_TAP")`. Result `{ recorded: true, at }`. Description: records the same tap as the app's Going to bed button, which Fern uses to guess last night's sleep tomorrow morning. It does not log a night.

**Write results.** `add_task`, `complete_task`, and other existing write tools also return a short readback (title, status, due) so a wrong call is visible. Additive only; existing fields stay.

### Phase 2: daily-use gaps

Tasks (always included):
- `update_task`: `id` plus any of `title`, `description`, `dueDate`, `dueTime`, `listId`, `status` (`NOT_STARTED | IN_PROGRESS | DONE`). An empty patch (no field besides `id`) is an error. `null` clears `description`, `dueDate`, `dueTime`, `listId`. Rules for the time: `updateTask` validates before it normalizes (`checkDue`, `tasks.ts:52-57`), so a merged `dueDate: null` with a leftover `dueTime` would throw. The tool therefore sets the merged `dueTime` to null whenever the merged `dueDate` is null. An explicitly supplied non-null `dueTime` together with `dueDate: null` is rejected ("A time needs a date"). `dueTime` alone edits the time on the task's existing date; a `dueTime` on a task with no date and no `dueDate` in the patch is an error. Fetches the task by id and user (not found for another user's id), merges, calls `updateTask`. Setting `status: NOT_STARTED` or `IN_PROGRESS` on a done task is how a task is reopened. `complete_task` stays.

Calendar (always included):
- `update_event`: `id` plus any of `title`, `date`, `start`, `end`, `kind`, `url`, `repeat`, `repeatUntil`, `taskId`. Empty patch is an error. Rules:
  - **Merge, do not replace.** `saveEvent` writes `taskId`, `url`, `repeat` and `repeatUntil` as null/`NONE` when they are omitted (`src/server/events.ts:110-125`), so the tool loads the event first and sends every field, with the patch applied on top. `null` clears `url`, `repeatUntil`, `taskId`.
  - **Whole series.** `list_events` returns occurrences that share the series id; the id always edits the whole series anchor, never one occurrence. Because of that, on a repeating event (`repeat` not `NONE`) a `date` change is rejected ("change a repeating event's day in the Fern app"); time of day, title, kind, url, repeat and repeatUntil are allowed. The tool description says so.
  - **Imported or read-only events** (`readOnly`, or with a stored `timeZone`) are refused with a message pointing to the source calendar.
  - **Sync is the tool's job.** `saveEvent` does not push to Google or Outlook; the app's actions call `afterEventSaved` separately (`src/app/actions/events.ts:27,42`). `update_event` and the extended `add_event` must call `afterEventSaved` themselves, the way the app action does, and the builder confirms whether `add_event` today skips it (if so, fixing that is in scope and noted in the plan).
- `add_event` gains optional `url`, `repeat` (whatever the `Recurrence` enum holds), `repeatUntil`.

Flow (always included):
- `pause_flow`, `resume_flow`, `skip_break`: no input; return the new flow state. (`skipBreak` does not settle sessions, `flow.ts:246-250`, so it needs no guard; only its readback uses `persist:false`.)
  **Must not discard.** `pauseFlow` and `resumeFlow` call `settleOpen` without its `noDiscard` guard (`src/server/flow.ts:211,218`), and `settleOpen` deletes a session paused over 12 hours that has under a minute of focus (`flow.ts:78`). Add an optional guard parameter to `pauseFlow` and `resumeFlow` that passes `noDiscard`, as `startFlow` and `finishFlow` already do for MCP; the MCP tools always pass it and report the refusal text ("end it in the Fern app").
  **Readbacks use `getFlowSummary(userId, now, { persist: false })`**, as `get_flow` does, so reading the state never deletes anything. The existing `start_flow` and `finish_flow` guards stay.
- `start_flow` gains optional `taskId`, so the timer can start on a task (the existing `startFlow` already accepts it; check ownership).

Money (area `money`):
- `pay_bill`: `id`; first checks the bill exists and belongs to the user ("Bill not found" otherwise), because `payBill` answers `already_paid` for a missing or foreign id too (`src/server/money.ts:41`). Then calls `payBill`; returns `status: "paid" | "already_paid"`. The description states the side effects: paying records an expense for the bill and completes a task linked to it (`money.ts:44-51`). `get_money` already returns bill ids.

Vault (area `vault`):
- `set_vault_done`: `id`, `done: boolean`; calls `setVaultDone`. Covers marking done and reopening.

Pages (area `pages`):
- `append_to_page`: `id`, `markdown`; converts with `markdownToBlocks`, appends blocks to the existing doc, saves with the current `revision` and a fresh `saveId`. On a revision conflict, re-read once and retry once, then fail with a clear message.
- `rename_page`: `id`, `title`; same revision and `saveId` handling and the same single retry, saving only the title (`savePage` accepts a title without a doc).
- `trash_page`, `restore_page`: `id`. Trash is the one removal allowed. Both act on a whole branch: `trashPage` trashes the page and everything under it, and `restorePage` takes the trash-root id and restores the branch (to the old parent, or the top level if that parent is gone or it would be too deep). The descriptions say so.
- `list_trash` (new, read, area `pages`): calls `listTrash`; returns the trash-root `id`, `title`, `deletedAt`, `pageCount`. Without it `restore_page` is unusable, because `list_pages`, `search_pages` and `get_page` skip trashed pages.
- `move_page`: `id`, optional `parentId` (null means top level), optional `position`; at least one is required. `movePage` needs both (`pages.ts:147`), so the tool reads the tree (`listPageTree`) and fills the omitted one: an omitted `parentId` keeps the page's current parent; an omitted `position` places it last among its new siblings.
- Replacing a whole page from Markdown is out: Markdown to blocks to Markdown is not lossless for rich blocks, so a replace could destroy content. Append and rename only.

Sleep (area `sleep`):
- `update_night`: `wakeOn` plus `bed`, `wake`; calls `saveNight` without `createOnly`. Edits, never deletes.

### Phase 3: lower value, optional later

Habit create, edit and archive; sleep settings; reminders list and acknowledge; `get_money` for months other than the current one if not already supported. Not in this plan's scope; listed so the builder does not add them.

### Cross-cutting

- **Docs:** update `docs/mcp.md` tool lists and the "tools not tied to an area" sentence.
- **Tests:** extend `src/mcp/write-tools.test.ts` in its current style. For each tool: happy path, validation error, not-found for an id that belongs to another user, and that a token without write access does not see a write tool, a token without the tool's area does not see it, and `list_trash` stays visible to a read-only token with the `pages` area. For `log_habit`: add partial amount, add to complete, negative correction to zero, no-target habit rejected, zero/multiple actions rejected, `done: true` unchanged.
- **Readback:** results are built after the write from the same server function or a follow-up read, never from the request alone.

## Decided by the owner

- Allow edits and reopening.
- No deletes, except things that go to trash (pages).
- Spec goes to Codex for review instead of the owner; if Codex approves, write the implementation plan. Do not implement yet: a redesign is in progress and this work follows it.

## Claude's calls (check these)

1. `done: false` on `log_habit` reopens a day by removing its log. It is the only "undo" for the water mistake, and the only row-removal in the whole design (reviewers flagged it as a possible delete; I treat it as the owner's "reopening"). Approved by the owner's "allow edits and reopening" (see the retention note under Non-goals).
2. Negative `amount` allowed, as a correction; a day that reaches 0 loses its log row (same exception).
3. Pages: append and rename only, no whole-page replace.
4. Approach A (granular tools), about 17 new tools, phased 1 to 3.
5. Reminders and habit management deferred.
6. Repeating events: the id edits the whole series, and moving a series to another day is refused (app only).
7. New server-side changes are small and additive: `open` and `skip-set` habit actions, a `noDiscard` option on `pauseFlow`/`resumeFlow`.

## Left to the builder

- Exact zod shapes and error text, tool order, and the shape of each readback.
- How to read current state for `update_task` and `update_event` merges (reuse `listTasks` or a single-row fetch; add one if absent).
- Where `append_to_page` and `rename_page` get the current `revision` (`getPage` returns it; confirm).
- Which phase-2 tools to batch into one PR. Phase 1 should be its own small change.
