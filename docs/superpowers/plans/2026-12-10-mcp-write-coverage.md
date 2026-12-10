# MCP Write Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**HOLD:** Do not start until the owner says so. A redesign is in progress and this work follows it. Work on the checked-out branch; never create branches or worktrees unasked, and never open a PR unasked.

**Goal:** Let an assistant connected over MCP do what the owner does by tapping in Fern on a normal day: add to a habit, log going to bed, edit and reopen tasks, edit events, pause and resume focus, pay a bill, mark vault items done, append to and rename pages, and trash and restore pages, without ever deleting data.

**Architecture:** Keep the existing shape: one `ToolDef` per tool in `src/mcp/write-tools.ts` (and `read-tools.ts` for `list_trash`), strict zod input, calling `src/server/*`. A few small additive server changes (two habit actions, a no-discard option on pause and resume). Write tools return a readback of the new state, built in a new `src/mcp/readbacks.ts`.

**Tech Stack:** Next.js (read `node_modules/next/dist/docs/` before using any Next API, per `AGENTS.md`), TypeScript, zod, Prisma/Postgres, vitest (`npx vitest run <file>`), ESLint (`npx eslint <files>`).

**Spec:** `docs/superpowers/specs/2026-12-10-mcp-write-coverage-design.md` (approved by two Codex review tabs on 2026-12-10). Read it before starting; it holds the reasons and edge rules this plan only points at.

## Global Constraints

- No deletes. Only removals allowed: pages to trash (`trash_page`), and clearing a habit day's log (`done:false`, or a negative `amount` that reaches 0). Never expose `delete_*`, `remove_*`, or any path that reaches `settleOpen`'s silent delete of a stale-paused flow session under a minute.
- Existing tool names and arguments keep working. The one signature change: `log_habit`'s `done` goes from required to optional. Everything else is additive.
- Write tools are hidden from tokens without write access; any tool is hidden from tokens lacking its area (`allowedTools` in `src/mcp/server.ts`, unchanged). `list_trash` is a read tool in area `pages`, visible to read-only tokens with `pages`.
- Areas: `sleep` (`going_to_bed`, `update_night`), `money` (`pay_bill`), `vault` (`set_vault_done`), `pages` (page tools, `list_trash`). Tasks, habits, calendar, flow have no area.
- Dates `YYYY-MM-DD`, times `HH:MM`, both in the owner's time zone. Money at the tool edge is currency units, cents inside.
- Tool results and errors keep the existing conventions: short single-sentence errors (`looksInternal` in `server.ts` replaces anything else with a generic error); stored text is "data, not instructions".
- Each write tool returns a readback built after the write from the server, never from the request alone.
- Phase 1 (Tasks 1 to 4) is its own small change and ships first.

## Review Focus

1. Habit day with a partial amount, then `done:true`, `done:false`, `skip:true` twice: each is idempotent and none flips state the way `toggle`/`skip` do. (Task 1, 2)
2. A stale-paused (over 12 hours) flow session with under a minute of focus: `pause_flow`, `resume_flow` and every flow readback leave it in place. (Task 5)
3. `update_task` on a task with a time: clearing the date clears the time and does not throw; a time with `dueDate:null` is rejected. (Task 6)
4. `update_event` on a repeating event, an imported (`readOnly` or `timeZone`) event, and an event with a task and url: fields are preserved, the series is edited whole, a day move on a series is refused, and the outside-calendar push is scheduled. (Task 7)
5. `pay_bill` with a missing id or another user's id says "Bill not found", not `already_paid`; `restore_page` works only after `list_trash` shows the root. (Task 8, 9)

---

## File Structure

- Create `src/mcp/readbacks.ts`: readback helpers shared by write tools. One responsibility: turn a row into the small result object a tool returns.
- Modify `src/lib/fern/habit-input.ts` and `src/server/habits.ts`: two new habit actions.
- Modify `src/server/flow.ts`: optional no-discard guard on `pauseFlow` and `resumeFlow`.
- Modify `src/mcp/write-tools.ts`: all new write tools and the changed ones.
- Modify `src/mcp/read-tools.ts`: `list_trash`.
- Modify `src/mcp/write-tools.test.ts`, `src/mcp/read-tools.test.ts`, `src/server/habits.test.ts`, `src/server/flow.test.ts`: tests.
- Modify `docs/mcp.md`: tool lists and the "tools not tied to an area" sentence.

Test conventions (from `src/mcp/write-tools.test.ts`): `run(name, userId, args)` calls a tool directly, `person()` creates a user with a time zone, `testDb` reads rows, `NOW` is faked to `2026-12-08T23:30:00Z` (Dec 8 in Los Angeles). Add each new tool's name to the sorted list in the "write tools: shape" test and its `area` to the `areas` expectation, in the task that adds it.

---

### Task 1: Habit actions `open` and `skip-set` (server)

**Files:**
- Modify: `src/lib/fern/habit-input.ts:39-45`
- Modify: `src/server/habits.ts:51-85` (`logHabit`)
- Test: `src/server/habits.test.ts`

**Interfaces:**
- Produces: `HabitAction` gains `{ type: "open" } | { type: "skip-set" }`. `logHabit(userId, habitId, ymd, action)` handles both under the existing row lock.

- [ ] **Step 1: Write failing tests** in `src/server/habits.test.ts`, using its existing setup:
  - `open clears a done, partial and skipped day, and is a no-op on an empty day` (assert `habitLog.count()` is 0 after each, no error on empty).
  - `skip-set writes SKIPPED once and stays SKIPPED when repeated` (two calls, row status `SKIPPED`, one row).
  - `skip-set replaces a partial amount with SKIPPED`.
  - `toggle and skip behave as before` (an unchanged-behavior regression: `toggle` on empty gives DONE at target; `skip` twice returns to empty).
- [ ] **Step 2: Run** `npx vitest run src/server/habits.test.ts`. Expected: the new tests FAIL (unknown action type).
- [ ] **Step 3: Extend** `habitActionSchema` and `HabitAction` with the two literals. In `logHabit`: `open` calls `remove()` when `existing`; `skip-set` calls `write({ status: "SKIPPED", amount: null })` unless `existing?.status === "SKIPPED"`. Leave `toggle`, `done`, `add`, `skip` untouched.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(habits): idempotent open and skip-set actions`.

### Task 2: `log_habit` with `amount`, `done:false`, `skip`, and readback

**Files:**
- Create: `src/mcp/readbacks.ts`
- Modify: `src/mcp/write-tools.ts` (`habitInput`, `log_habit`)
- Test: `src/mcp/write-tools.test.ts`

**Interfaces:**
- Consumes: Task 1 actions.
- Produces in `readbacks.ts`: `habitDayReadback(userId: string, habitId: string, date: string): Promise<{ habitId: string; date: string; name: string; amount: number | null; target: number | null; unit: string | null; done: boolean; skipped: boolean }>`. Uses `isCompleted` from `src/lib/fern/habit-rules.ts` with the habit's rule to compute `done`.

- [ ] **Step 1: Write failing tests** (name each as shown):
  - `log_habit amount adds to the day` (water habit target 5 step 1: `amount: 1` twice gives `amount: 2`, `done: false`; result carries `target: 5, unit: "liters"`).
  - `log_habit amount reaching the target is done`.
  - `log_habit negative amount corrects, and 0 removes the log`.
  - `log_habit amount on a habit with no target is rejected` ("This habit has no amount to add to").
  - `log_habit done:true still sets the whole target` (unchanged behavior).
  - `log_habit done:false reopens a done day; done:false on an empty day is fine`.
  - `log_habit skip:true is idempotent`.
  - `log_habit rejects zero actions, and rejects two` (e.g. `{ habitId }`, `{ habitId, done: true, amount: 1 }`).
  - `log_habit amount 0 and non-integer are rejected`.
  - `log_habit refuses another user's habit` ("Habit not found").
- [ ] **Step 2: Run** `npx vitest run src/mcp/write-tools.test.ts -t log_habit`. Expected: FAIL.
- [ ] **Step 3: Change `habitInput`** to `{ habitId: id, date: ymd.optional(), done: z.boolean().optional(), amount: z.number().int().refine((n) => n !== 0, "Amount cannot be 0").optional(), skip: z.literal(true).optional() }`. In `log_habit.run`: count the provided actions among `done`, `amount`, `skip`; not exactly one is an error ("Give exactly one of done, amount or skip"). Map: `done:true` to `{type:"done"}`, `done:false` to `{type:"open"}`, `amount` to `{type:"add", amount}`, `skip` to `{type:"skip-set"}`. Return `habitDayReadback(...)`. Replace the description with text that says: `done: true` sets the whole day to its target; use `amount` to add part of it (negative to correct); `done: false` reopens the day by clearing its log; `skip: true` skips the day; give exactly one.
- [ ] **Step 4: Run** the same command, then the whole file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): log_habit adds amounts, reopens and skips`.

### Task 3: `going_to_bed`

**Files:** Modify `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:** Produces tool `going_to_bed`: area `sleep`, write, input `{}`, result `{ recorded: true; at: string }` (ISO instant).

- [ ] **Step 1: Write failing tests:** `going_to_bed stores one BED_TAP signal at now` (assert `sleepSignal` rows: one, kind `BED_TAP`, `at` equals `NOW`; result `at` equals `NOW.toISOString()`); `going_to_bed is registered under the sleep area`.
- [ ] **Step 2: Run** `-t going_to_bed`. Expected: FAIL.
- [ ] **Step 3: Implement** by calling `recordSignal(auth.userId, "BED_TAP")` from `src/server/sleep.ts`. Description: records the same tap as the app's Going to bed button, which Fern uses to guess last night's sleep tomorrow morning; it does not log a night.
- [ ] **Step 4: Run** the same command. Expected: PASS. Update the shape-test name list and `areas`.
- [ ] **Step 5: Commit** `feat(mcp): going_to_bed tool`.

### Task 4: Readbacks for existing write tools

**Files:** Modify `src/mcp/readbacks.ts`, `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:**
- Produces in `readbacks.ts`: `taskReadback(userId: string, taskId: string): Promise<{ id: string; title: string; status: "NOT_STARTED" | "IN_PROGRESS" | "DONE"; dueDate: string | null; dueTime: string | null; listId: string | null }>` (`dueTime` as `HH:MM`). Reused by Task 6.

- [ ] **Step 1: Write failing tests:** `add_task returns id plus title, status and due` and `complete_task returns the task readback` (`status: "DONE"`); existing assertions on `id` and `done:true` must still hold (additive).
- [ ] **Step 2: Run** `-t "add_task and complete_task"`. Expected: FAIL.
- [ ] **Step 3: Implement** `taskReadback` and spread it into `add_task`'s and `complete_task`'s results alongside the existing fields.
- [ ] **Step 4: Run** the full file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): write results report the new state`.

---

### Task 5: Flow tools without discarding

**Files:**
- Modify: `src/server/flow.ts:211-225` (`pauseFlow`, `resumeFlow`), and `skipBreak` untouched
- Modify: `src/mcp/write-tools.ts`
- Test: `src/server/flow.test.ts`, `src/mcp/write-tools.test.ts`

**Interfaces:**
- Produces: `pauseFlow(userId, now?, opts?: { refuseDiscard?: boolean })` and `resumeFlow(userId, now?, opts?: { refuseDiscard?: boolean })`; when `refuseDiscard` and `settleOpen` would delete, they throw `"A paused Flow session is waiting. Open Fern to clear it."` (the same text `startFlow` uses) and the transaction rolls back. Tools `pause_flow`, `resume_flow`, `skip_break` (input `{}`), each returning `{ running: boolean; paused: boolean; ... }` taken from `getFlowSummary(userId, new Date(), { persist: false })` (builder picks the exact fields from `FlowSummary`; include whether a session is active and paused). `start_flow` gains optional `taskId`.

- [ ] **Step 1: Write failing tests:**
  - server: `pauseFlow with refuseDiscard throws and keeps a stale-paused session under a minute` and the same for `resumeFlow`; `without the option they behave as before`.
  - tool: `pause_flow then resume_flow round-trips a running session`; `pause_flow and resume_flow leave a stale-paused short session in place and say to open Fern`; `pause_flow does nothing when no session runs` (no error); `skip_break clears the break`; `start_flow with taskId starts on that task` and `start_flow with another user's taskId is refused`.
- [ ] **Step 2: Run** both files with `-t flow`. Expected: FAIL.
- [ ] **Step 3: Implement** the option by passing `opts.refuseDiscard ? <message> : undefined` as `settleOpen`'s `noDiscard`. Tools call with `{ refuseDiscard: true }`. Readbacks use `persist:false`. `start_flow` passes `taskId` to `startFlow` (its input already takes it).
- [ ] **Step 4: Run** both files. Expected: PASS. Update shape test list.
- [ ] **Step 5: Commit** `feat(mcp): pause, resume and skip break without discarding`.

### Task 6: `update_task`

**Files:** Modify `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:**
- Consumes: `taskReadback` (Task 4), `updateTask(userId, taskId, edit: TaskEdit)` from `src/server/tasks.ts`.
- Produces: tool `update_task`, input `{ id; title?; description?: string|null; dueDate?: ymd|null; dueTime?: hhmm|null; listId?: id|null; status?: "NOT_STARTED"|"IN_PROGRESS"|"DONE" }`, returns `taskReadback`.

- [ ] **Step 1: Write failing tests:**
  - `update_task changes only the given fields` (title only; the rest unchanged).
  - `update_task with status NOT_STARTED reopens a done task` (`doneAt` becomes null).
  - `update_task with dueDate null clears the date and the time` (task had `dueTime`; must not throw).
  - `update_task with dueDate null and a non-null dueTime is rejected` ("A time needs a date").
  - `update_task dueTime alone edits the time on the existing date`; `dueTime on a task with no date is rejected`.
  - `update_task dueTime null clears only the time`.
  - `update_task null clears description and listId`.
  - `update_task rejects an empty patch`; `refuses another user's task and another user's listId`.
- [ ] **Step 2: Run** `-t update_task`. Expected: FAIL.
- [ ] **Step 3: Implement:** load the task by `id` and user (error "Task not found"), merge the patch over it (`undefined` keeps, `null` clears), set merged `dueTime` to null whenever merged `dueDate` is null *unless* the patch itself supplied a non-null `dueTime` (that case is rejected before calling), convert `dueTime` with `minutesOf`, call `updateTask`, return `taskReadback`.
- [ ] **Step 4: Run** the full file. Expected: PASS. Update shape test.
- [ ] **Step 5: Commit** `feat(mcp): update_task`.

### Task 7: Events: `update_event`, richer `add_event`, and sync

**Files:** Modify `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:**
- Consumes: `saveEvent`, `afterEventSaved(userId, eventId)` from `src/server/calendar-sync-runner.ts`.
- Produces: `add_event` gains optional `url`, `repeat`, `repeatUntil` (use the `Recurrence` values from `prisma/schema.prisma`). Tool `update_event`, input `{ id; title?; date?; start?; end?; kind?; url?: string|null; repeat?; repeatUntil?: ymd|null; taskId?: id|null }`, returns `{ id; title; startsAt; endsAt; kind; repeat; repeatUntil; url; taskId }`.

- [ ] **Step 1: Write failing tests:**
  - `update_event keeps taskId, url, repeat and repeatUntil it was not given` (event with all four; patch the title; all four survive).
  - `update_event null clears url, repeatUntil and taskId`.
  - `update_event changes the time of day of a repeating event but refuses to change its date`.
  - `update_event on a one-off event can change the date`.
  - `update_event refuses a readOnly event and an event with a stored timeZone` (message points to the source calendar).
  - `update_event rejects an empty patch, an end before start, and another user's event`.
  - `add_event with repeat and url stores them`.
  - `add_event and update_event schedule the outside-calendar push` (mock `@/server/calendar-sync-runner` `afterEventSaved` with `vi.mock`; assert called with the user id and the event id; a failing push must not fail the tool).
- [ ] **Step 2: Run** `-t event`. Expected: FAIL.
- [ ] **Step 3: Implement.** Load the event by id and user ("Event not found"); merge; for a repeating event reject a patch containing `date`; convert date and times with `zonedTimeToUtc` in the owner's zone, keeping the existing date when only `start`/`end` change; call `saveEvent` with all fields. Schedule the push after the write: first read `node_modules/next/dist/docs/` for `after()` and use it if it works in the MCP route handler; otherwise call `afterEventSaved` without awaiting and swallow its error. Apply the same to `add_event`.
- [ ] **Step 4: Run** the full file. Expected: PASS. Update shape test.
- [ ] **Step 5: Commit** `feat(mcp): update_event, repeat and url on add_event, calendar sync`.

### Task 8: `pay_bill` and `set_vault_done`

**Files:** Modify `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:** Tools `pay_bill` (area `money`, input `{ id }`, returns `{ id; status: "paid" | "already_paid" }`) and `set_vault_done` (area `vault`, input `{ id; done: boolean }`, returns the item's `{ id; title; done: boolean }` from `setVaultDone`'s `VaultItemView`; builder checks the exact field name for the done flag).

- [ ] **Step 1: Write failing tests:** `pay_bill pays an unpaid bill, records an expense and completes a linked task`; `pay_bill on a paid bill says already_paid and records nothing new`; `pay_bill with a missing id says Bill not found`; `pay_bill with another user's bill says Bill not found and changes nothing`; `set_vault_done marks done and reopens`; `set_vault_done refuses another user's item`; both registered in their areas.
- [ ] **Step 2: Run** `-t "pay_bill|set_vault_done"`. Expected: FAIL.
- [ ] **Step 3: Implement.** `pay_bill` first does `db.bill.findFirst({ where: { id, userId } })` and throws "Bill not found", then `payBill`. Its description states that paying records an expense for the bill and completes a task linked to it. `set_vault_done` calls `setVaultDone`.
- [ ] **Step 4: Run** the full file. Expected: PASS. Update shape test and `areas`.
- [ ] **Step 5: Commit** `feat(mcp): pay_bill and set_vault_done`.

### Task 9: Pages: append, rename, move, trash, restore, `list_trash`

**Files:** Modify `src/mcp/write-tools.ts`, `src/mcp/read-tools.ts`; Test `src/mcp/write-tools.test.ts`, `src/mcp/read-tools.test.ts`.

**Interfaces:**
- Consumes: `getPage` (returns `revision`, `doc`), `savePage(userId, id, { title?, doc?, baseRevision, saveId })`, `movePage(userId, id, { parentId, position })`, `trashPage`, `restorePage`, `listTrash`, `listPageTree`, `markdownToBlocks`.
- Produces (all area `pages`): `append_to_page { id; markdown }`, `rename_page { id; title }`, `move_page { id; parentId?: id|null; position?: int }`, `trash_page { id }`, `restore_page { id }` (write) and `list_trash {}` (read, returns `{ id; title; deletedAt; pageCount }[]`). Write tools return `{ id; title; revision }` (or `{ id }` for trash and restore).

- [ ] **Step 1: Write failing tests:**
  - `append_to_page adds blocks after the existing ones and bumps the revision`; `append_to_page retries once on a revision conflict then fails clearly` (simulate by saving the page between read and write with a mocked `savePage` first result, or by calling twice concurrently, builder's choice); `append_to_page rejects markdown over the page limit`.
  - `rename_page changes only the title and keeps the doc`.
  - `move_page with only parentId puts the page last under it`; `with only position keeps the parent`; `with neither is rejected`; `parentId null moves to the top level`.
  - `trash_page moves the page and its children to trash and they vanish from list_pages`; `list_trash shows the root with pageCount`; `restore_page with the root id brings the whole branch back`; `restore_page with a child's id is refused`; `trash_page of another user's page is refused`.
  - `list_trash is visible to a read-only token that has pages, and hidden without pages` (use `allowedTools` from `src/mcp/server.ts`).
  - Shape test: change the "nothing deletes" assertion to `no tool name matches /delete|remove/i`, and add `expect(writeTools.filter((t) => /trash/i.test(t.name)).map((t) => t.name)).toEqual(["trash_page"])`.
- [ ] **Step 2: Run** `-t "page|trash"` in both files. Expected: FAIL.
- [ ] **Step 3: Implement.** `append_to_page`: `getPage`, `markdownToBlocks(markdown)`, `savePage` with `doc: [...page.doc, ...blocks]`, `baseRevision: page.revision`, `saveId: crypto.randomUUID()`; on `{ ok: false, conflict: true }` re-read once and retry once. `rename_page` saves only `title` the same way. `move_page` reads `listPageTree` to fill the omitted field (keep current parent; or last position among the new parent's children). Descriptions of `trash_page` and `restore_page` say they act on the whole branch and that `restore_page` takes the id shown by `list_trash`.
- [ ] **Step 4: Run** both files. Expected: PASS. Update shape test lists and `areas`.
- [ ] **Step 5: Commit** `feat(mcp): page append, rename, move, trash and restore`.

### Task 10: `update_night`

**Files:** Modify `src/mcp/write-tools.ts`; Test `src/mcp/write-tools.test.ts`.

**Interfaces:** Tool `update_night`, area `sleep`, same input as `log_night` (`wakeOn`, `bed`, `wake`), returns `log_night`'s result shape. Calls `saveNight(userId, input)` without `createOnly`.

- [ ] **Step 1: Write failing tests:** `update_night replaces the times of an existing night`; `update_night on a day with no night says to use log_night` (error "No night is logged for that day; use log_night"); `update_night keeps the 12:00 bed-time rule`; `update_night rejects a night over 16 hours`; `log_night still refuses a second night`.
- [ ] **Step 2: Run** `-t night`. Expected: FAIL.
- [ ] **Step 3: Implement** by sharing the bed/wake conversion with `log_night` (extract one local helper rather than copying it), checking `sleepNight.findFirst({ where: { userId, wakeOn } })` first.
- [ ] **Step 4: Run** the full file. Expected: PASS. Update shape test and `areas`.
- [ ] **Step 5: Commit** `feat(mcp): update_night`.

### Task 11: Docs and final checks

**Files:** Modify `docs/mcp.md`.

- [ ] **Step 1:** Update the Tools section: every new and changed tool with its area and one-line effect, `log_habit`'s new arguments, `list_trash`, and the sentence listing tools not tied to an area (now includes the new calendar, flow, task and habit tools; `going_to_bed` and `update_night` are `sleep`).
- [ ] **Step 2: Run** `npx vitest run src/mcp src/server/habits.test.ts src/server/flow.test.ts`, then `npx eslint src/mcp src/server/habits.ts src/server/flow.ts src/lib/fern/habit-input.ts`, then `npx tsc --noEmit`. Expected: all pass with no errors.
- [ ] **Step 3: Manual check** against a dev server with a read-and-write token: `log_habit` `amount: 1` on water (shows 1 of 5), `going_to_bed`, `update_task` clearing a date, `pause_flow` then `resume_flow`, `trash_page` then `list_trash` then `restore_page`.
- [ ] **Step 4: Commit** `docs(mcp): document the new write tools`.

---

## Self-review

- **Spec coverage:** Phase 1 (habits, going to bed, readbacks, description) is Tasks 1 to 4. Tasks, calendar, flow, money, vault, pages, sleep edit are Tasks 5 to 10. Docs and tests are Task 11 and per task. Deferred items (reminders, habit create/edit, whole-page replace, deletes) have no tasks, as the spec says.
- **Spec's open items for the builder** are placed: the revision source (`getPage`, Task 9), `afterEventSaved` scheduling (Task 7), bill ids already in `get_money` (Task 8).
- **Type consistency:** `taskReadback` defined in Task 4, used in Task 6; `habitDayReadback` defined and used in Task 2; the flow guard message matches `startFlow`'s.
- **Review Focus** items 1 to 5 each map to tests in Tasks 1, 2, 5, 6, 7, 8 and 9.
