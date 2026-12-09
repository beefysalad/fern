# Flow, tied to tasks: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Flow a verb on tasks: a Focus button on task rows, a "Did you finish it?" prompt when a session ends, a per-task tally, and a Flow page that is the history.

**Architecture:** No schema change. The server already ends a session whose time is up and keeps it as `FlowSummary.last`; the prompt is derived from that. The tally is one new read over `FlowSession.taskId`. Animation uses framer-motion (already a dependency) on transform and opacity only.

**Tech Stack:** Next.js 16 (`cacheComponents`), Prisma 7, TanStack Query, framer-motion, vitest. Read `node_modules/next/dist/docs/` before touching routes (AGENTS.md).

**Spec:** `docs/superpowers/specs/2026-12-09-flow-tasks-design.md`

## Global Constraints

- No database migration. The `dailyGoal` preference stays in the database and in MCP output; only its UI is removed.
- No change to Block time, `get_flow`, `start_flow`, `finish_flow`, presets, the chime or notifications.
- The prompt window is 30 minutes after the session ended, on Today only.
- "Answered" is remembered in `localStorage` only, keyed by session id; it must work with storage missing.
- Animate `transform` and `opacity` only (a row collapse uses framer-motion layout). Wrap in `MotionConfig reducedMotion="user"`. Use `initial={false}` so nothing animates on first paint.
- Tour rules: at most four stops per page, unique targets, optional where data may be missing.
- Touch targets at least 44px on a phone. Real `<button>` elements, with `aria-label`s naming the task.
- Commits carry no tool attribution (project spec rule). Work stays on the checked-out branch `feat/onboarding-polish`.

## Review Focus

- A session started on a task that is then deleted (`taskId` becomes null): no prompt, no crash.
- The task was already checked off elsewhere before the prompt is answered: no prompt.
- A session finished under a minute is discarded: no `last`, no prompt.
- `localStorage` throws or is missing: the prompt may reappear within 30 minutes but nothing breaks.
- Two tabs answer the same prompt: the second "Yes" must not un-check the task (check off only if the task is still open).

---

### Task 1: Server: label default and `taskFocus`

**Files:**
- Modify: `src/server/flow.ts` (`startFlow`, new `taskFocus`)
- Test: `src/server/flow.test.ts`

**Interfaces:**
- Produces: `taskFocus(userId: string, taskIds: string[]): Promise<{ taskId: string; sessions: number; minutes: number }[]>`; `startFlow` sets `label` to the task title when a `taskId` is given and no label was.

- [ ] **Step 1: Write failing tests** in `src/server/flow.test.ts`: `"startFlow defaults the label to the task title"` (start with only `taskId`, expect `label === task.title`; an explicit label still wins); `"taskFocus sums finished sessions per task, ignores open sessions, other users and sessions with no task"` (two finished sessions of 25 and 50 minutes on task A give `{sessions: 2, minutes: 75}`; one open session and one other-user session add nothing; a task with none is absent from the result).
- [ ] **Step 2: Run** `npx vitest run src/server/flow.test.ts`. Expected: the two new tests FAIL.
- [ ] **Step 3: Implement.** In `startFlow`, select `title` in the existing task lookup and `label ??= task.title`. `taskFocus` is one `groupBy` on `flowSession` where `userId`, `taskId in taskIds`, `endedAt not null`, summing `minutes` and counting rows; cap `taskIds` at 500.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): name a session after its task, and add a per-task focus read`.

### Task 2: Action, query and hook for the tally

**Files:**
- Modify: `src/app/actions/flow.ts`, `src/components/query-keys.ts`, `src/components/fern/hooks/flow.ts`
- Test: none (thin wiring; covered by Task 1 and type checks)

**Interfaces:**
- Consumes: `taskFocus` from Task 1.
- Produces: server action `fetchTaskFocus(taskIds: string[])` returning the same shape; `qk.taskFocus(userId)`; hook `useTaskFocus(): Map<string, { sessions: number; minutes: number }>`. The Flow mutations (start, finish, log, remove, discard) also invalidate `qk.taskFocus`.

- [ ] **Step 1:** Add the action with `requireUser()` and a `z.array(z.string()).max(500)` parse.
- [ ] **Step 2:** Add `useTaskFocus`: one query that asks for the ids of the tasks in the store (`useFern`), keyed by user and by a stable sorted-ids signature, returning a `Map`; `enabled` only when there is at least one open task.
- [ ] **Step 3:** In `useFlow`'s mutations, invalidate the tally key on success.
- [ ] **Step 4: Verify** `npx tsc --noEmit` is clean.
- [ ] **Step 5: Commit** `feat(flow): a hook for each task's focus tally`.

### Task 3: The prompt rule, as a pure function

**Files:**
- Modify: `src/lib/fern/flow.ts`
- Test: `src/lib/fern/flow.test.ts`

**Interfaces:**
- Produces: `askDoneAbout(last: { id: string; taskId: string | null; endedAt: string | null } | null, task: { id: string; done: boolean } | null, answered: boolean, now: number): boolean`, and the constant `ASK_DONE_WINDOW_MS = 30 * 60_000`.

- [ ] **Step 1: Write failing tests**, a table: shows for a task session ended 5 minutes ago with an open task; does not show when `last` is null, `taskId` is null, `endedAt` is null, the task is null (deleted), the task is done, `answered` is true, or the session ended 31 minutes ago; shows at exactly 29 minutes 59 seconds.
- [ ] **Step 2: Run** `npx vitest run src/lib/fern/flow.test.ts`. Expected: FAIL (not defined).
- [ ] **Step 3: Implement** the function from those cases. No I/O.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): decide when to ask whether a task is finished`.

### Task 4: Focus button and tally on task rows

**Files:**
- Modify: `src/components/fern/app/shared.tsx` (`TaskRow`), `src/app/fern.css`
- Test: `src/components/fern/app/shared.test.tsx` if a TaskRow test exists, otherwise the Task 3 and 1 tests carry it

**Interfaces:**
- Consumes: `useFlowTimer().start`, `.phase`; `useTaskFocus()`.
- Produces: a `Focus` button on open rows with `aria-label={"Focus on " + t.title}`, `disabled` while `phase` is `running` or `paused`; a meta fragment "n session(s), m min" when `n >= 1`; the row gets a soft accent highlight class while its task is the active session's task.

- [ ] **Step 1:** Add the button (play icon plus "Focus", 44px tall on a phone) calling `start({ taskId: t.id })`, and the tally text from `useTaskFocus`.
- [ ] **Step 2:** Add the highlight class driven by `summary.active?.taskId === t.id`, with a short `transition: background-color`.
- [ ] **Step 3: Verify** `npx tsc --noEmit` and `npx eslint src/components/fern/app/shared.tsx`.
- [ ] **Step 4: Commit** `feat(flow): start a focus session from a task row`.

### Task 5: The prompt in the Flow bar, animated

**Files:**
- Modify: `src/components/fern/app/flow-bar.tsx`, `src/app/fern.css`
- Create: `src/components/fern/app/flow-ask.tsx`

**Interfaces:**
- Consumes: `askDoneAbout`, `ASK_DONE_WINDOW_MS` (Task 3); store `toggleTask(id)`, `tasks`; `useFlowTimer().start`.
- Produces: `FlowAsk({ last, task })` component with three buttons, **Yes, check it off** (calls `toggleTask` only if the task is still open), **Another session** (`start({ taskId })`), **Not yet**; answered ids stored under `localStorage` key `fern.flow.answered` as a short list (keep the last 20), read and written inside `try`.

- [ ] **Step 1:** In `FlowBar`, compute the prompt condition with `askDoneAbout` (phases `break` and `idle`); render `FlowAsk` in place of the plain break line, keeping the break countdown visible inside it.
- [ ] **Step 2:** Animation: `AnimatePresence initial={false}` around the bar states with a spring (stiffness 380, damping 32) on height and opacity; the progress bar becomes a `scaleX` transform with a one second linear transition; the prompt crossfades from the running bar using a shared `layoutId`, then its buttons rise in with a 40 ms stagger; checking a task off draws the check (`pathLength`, about 250 ms) and the row leaves with a layout animation. Wrap the bar in `MotionConfig reducedMotion="user"`.
- [ ] **Step 3: Verify** `npx tsc --noEmit`, `npx eslint src/components/fern/app`, and `npx vitest run src/components src/lib/fern`.
- [ ] **Step 4: Commit** `feat(flow): ask whether the task is finished when a session ends`.

### Task 6: The Flow page becomes the history

**Files:**
- Modify: `src/components/fern/app/flow.tsx`, `src/app/fern.css`, `src/server/flow.ts` (`taskFocus` gains `since?: Date`), `src/app/actions/flow.ts`, `src/components/fern/hooks/flow.ts`
- Test: `src/server/flow.test.ts`; existing flow tests must keep passing

**Interfaces:**
- Consumes: `useTaskFocus`; `taskFocus(userId, taskIds, since?)` extends Task 1's signature with an optional third argument.
- Produces: a "By task" card (top five tasks by minutes this week) next to "By list"; no daily-goal dots, no "Your goal" card.

- [ ] **Step 1:** Remove the "n of goal" dots from the Today card and the "Your goal" card. Keep the session log, Planned, the list tiles, the week chart and "+ Log a past session".
- [ ] **Step 2:** Add the "By task" card. It needs the week's per-task minutes, so extend the same `taskFocus` query with an optional `since: Date` argument (add a failing server test first: `taskFocus` with `since` ignores older sessions), and pass the start of this week.
- [ ] **Step 3: Verify** `npx tsc --noEmit`, `npx eslint src/components/fern/app/flow.tsx`, `npx vitest run src/server/flow.test.ts`.
- [ ] **Step 4: Commit** `feat(flow): the Flow page shows where focus time went`.

### Task 7: Intro and tour copy

**Files:**
- Modify: `src/lib/fern/intros.ts` (`INTROS.flow`), `src/lib/fern/intros.test.ts`

**Interfaces:**
- Consumes: the `data-tour` targets that exist after Task 6 (`flow-timer`, `flow-lists`, and the new "By task" card as `flow-tasks`).

- [ ] **Step 1: Update the tests** that pin Flow's stop targets in `intros.test.ts` to the new list, and add `data-tour="flow-tasks"` to the By task card.
- [ ] **Step 2:** Rewrite `INTROS.flow` (summary, title, body, stops) around "Pick a task, focus on it, and Fern asks if you are done". Keep it within the tour rules.
- [ ] **Step 3: Verify** `npx vitest run src/lib/fern/intros.test.ts`.
- [ ] **Step 4: Commit** `feat(flow): tour copy for focusing on tasks`.

### Task 8: Whole-change verification

- [ ] **Step 1:** `npx tsc --noEmit`, `npx eslint src`, `npx vitest run src`. Expected: clean, with only the stale `.claude/worktrees/` failures.
- [ ] **Step 2:** Look at Today and the Flow page in a browser at desktop and phone width, with reduced motion on and off: start from a row, let it end (or finish early after a minute), answer each button, check off, and confirm nothing jumps. Report anything that could not be checked.
