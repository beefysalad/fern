# Flow Timer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Pomodoro-style Flow timer with its own page, a countdown visible everywhere, and sessions recorded on Today.

**Architecture:**
- **The server owns the running session.** It is a `FlowSession` row with `endedAt` null, at most one per person, and it is completed lazily on any read once its time is up.
- **Clients derive the countdown** from `startedAt`, `pausedMs` and `pausedAt`, corrected by the server's `now`.
- **A single `FlowClock` in the layout** ticks the countdown, chimes, notifies and sets the tab title.

**Tech Stack:** Next.js 16.5 (server actions), React 19, Prisma 7 (adapter-pg, client in `src/generated/prisma`), TanStack Query, zod, vitest against local Postgres `fern_test`.

**Spec:** `docs/superpowers/specs/2026-12-08-flow-timer-design.md`

## Global Constraints

- **Name:** the timer is "Flow"; one session is a "Flow session"; time spent reads "in flow". Do not rename Today's Focus card or Block time.
- **Presets:** 25/5, 50/10 and 15/3. The defaults are `flowFocusMinutes` 25, `flowBreakMinutes` 5 and `flowDailyGoal` 4 (goal range 1 to 12).
- **Bounds:** `focusMinutes` is 1 to 180; `breakMinutes` is 0 to 60; `minutes` is null or 1 to 180.
- **Times:** shown with `fmt` (12-hour); durations with `fmtDuration` from `src/lib/fern/sleep.ts`.
- **Notifications:** only while Fern is open, only when `localStorage["fern.reminders.notify"] === "1"`, through `showNotification` from `src/components/fern/reminder-bell.tsx`.
- **Database commands:** only against localhost (`fern_test` for tests, `fern` for dev). Never use the Neon URLs in `.env`. Export `DIRECT_URL` and `DATABASE_URL` from `.env.test` before any prisma command.
- **Commits:** no tool attribution in commit messages. Everything stays on `feat/sleep-tracker`.

## Review Focus

1. **Two tabs:** Start in tab A, then Start in tab B. B must show A's session, not an error toast or a second session. *Pinned in Task 3:* `startFlow` rejects with `/already running/`, and the hook refetches on that error.
2. **Laptop asleep mid-session:** the session is completed on the next read at exactly `startedAt + pausedMs + focusMinutes`, not at "now". *Pinned in Task 2* (`completeIfDue`) *and Task 3* (summary read).
3. **Paused overnight:** a paused session must never complete by itself, and must not count toward minutes until it is finished. *Pinned in Task 2.*
4. **A session across midnight** counts for the day it started, in the person's zone. *Pinned in Task 2* (`weekStats` across a zone boundary).
5. **Chime fires twice** when two tabs are open. A `localStorage` key per session id guards it. *Pinned in Task 4* (`shouldAnnounce`).

---

### Task 1: Schema, migration and constraints

**Files:**
- Modify: `prisma/schema.prisma`
  - Add a `FlowSession` model and a `FlowSource` enum (`TIMER`, `MANUAL`).
  - Add back-relations `flowSessions FlowSession[]` on `User`, `Task`, `List` and `Event`.
  - Add the `Preference` fields `flowFocusMinutes Int @default(25)`, `flowBreakMinutes Int @default(5)` and `flowDailyGoal Int @default(4)`.
- Create: `prisma/migrations/20261209010000_flow/migration.sql`. Write the SQL by hand in the style of `20261208235900_sleep`: the table, enum, index `("userId","startedAt")`, the foreign keys (User cascade; Task, List and Event `SET NULL`), plus these raw constraints:
  ```sql
  ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_focus" CHECK ("focusMinutes" BETWEEN 1 AND 180);
  ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_break" CHECK ("breakMinutes" BETWEEN 0 AND 60);
  ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_paused" CHECK ("pausedMs" >= 0);
  ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_order" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");
  ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_minutes" CHECK ("minutes" IS NULL OR "minutes" BETWEEN 1 AND 180);
  CREATE UNIQUE INDEX "FlowSession_one_open" ON "FlowSession"("userId") WHERE "endedAt" IS NULL;
  ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowFocus" CHECK ("flowFocusMinutes" BETWEEN 1 AND 180);
  ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowBreak" CHECK ("flowBreakMinutes" BETWEEN 0 AND 60);
  ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowGoal" CHECK ("flowDailyGoal" BETWEEN 1 AND 12);
  ```
- Test: `src/server/constraints.test.ts`, adding a `describe("flow constraints")`.

- [ ] **Step 1: Write the failing tests.**
  - "rejects lengths out of range and an end before the start": `focusMinutes` 0 and 181, `breakMinutes` 61, `pausedMs` −1, and `endedAt < startedAt` each reject with `/constraint/i`.
  - "allows one open session per person": a second open row for the same user rejects with `code: "P2002"`; an open row for a second user and a closed row for the first both resolve.
  - "rejects a daily goal outside 1 to 12": 0 and 13 reject.
- [ ] **Step 2:** Run `npx vitest run src/server/constraints.test.ts`. Expected: FAIL, because `testDb.flowSession` is undefined.
- [ ] **Step 3:** Edit the schema, write the migration, then run `npx prisma generate`. Apply it to `fern_test` and `fern` with `prisma migrate deploy` (localhost URLs only).
- [ ] **Step 4:** Run `npx vitest run src/server/constraints.test.ts src/server/preferences.test.ts`. Expected: PASS. If the preferences defaults test enumerates fields, extend it.
- [ ] **Step 5:** Commit `feat(flow): sessions table, presets and constraints`.

### Task 2: Pure rules (`src/lib/fern/flow.ts`)

**Interfaces:**
- Produces:
  ```ts
  export const FLOW_PRESETS: readonly { focus: number; break: number }[]; // [{25,5},{50,10},{15,3}]
  export type FlowTimes = { startedAt: Date; pausedAt: Date | null; pausedMs: number; focusMinutes: number; breakMinutes: number };
  export function elapsedMs(s: FlowTimes, now: Date): number;              // (pausedAt ?? now) − startedAt − pausedMs, ≥ 0
  export function remainingMs(s: FlowTimes, now: Date): number;            // focus·60000 − elapsed, clamped ≥ 0
  export function completeIfDue(s: FlowTimes, now: Date): { endedAt: Date; minutes: number; breakEndsAt: Date } | null; // null when paused or not due
  export function finishEarly(s: FlowTimes, now: Date): { endedAt: Date; minutes: number; breakEndsAt: Date } | null;   // null (=delete) when < 1 whole minute
  export function clockLabel(ms: number): string;                         // "25:00", "4:05", "0:00"; ceil to the second
  export type FlowDone = { startedAt: Date; minutes: number; listId: string | null };
  export function weekStats(done: FlowDone[], today: string, tz: string): { days: { ymd: string; minutes: number }[]; total: number; sessions: number; streak: number; byList: { listId: string | null; minutes: number }[] };
  ```
  `days` holds 7 entries from `mondayOf(today)`. `byList` is sorted by minutes, largest first. `streak` counts back from today, and today having no session doesn't break it. Its lookback covers whatever `done` contains.
- Test: `src/lib/fern/flow.test.ts`

- [ ] **Step 1: Write the failing tests**, one `it` each:
  - `elapsedMs` subtracts `pausedMs` and freezes at `pausedAt`.
  - `remainingMs` never goes negative.
  - `completeIfDue`, for a 25/5 session started 10:00 with 2 minutes paused, at 10:40, returns `endedAt` 10:27, `minutes` 25 and `breakEndsAt` 10:32.
  - `completeIfDue` returns null while paused, even hours later, and null before the end.
  - `finishEarly` at 9m59s returns `minutes` 9 and a break from now; at 59s it returns null.
  - `clockLabel(1_499_001)` is `"25:00"`, `clockLabel(245_000)` is `"4:05"`, and `clockLabel(0)` is `"0:00"`.
  - `weekStats` with tz `America/Los_Angeles`: a session at `2026-12-08T07:30Z` (11:30 PM on Dec 7 locally) counts for Dec 7; streak counting; `byList` ordering.
- [ ] **Step 2:** Run `npx vitest run src/lib/fern/flow.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement using `utcToZoned`, `addDays` and `diffDays` from `./dates`, and `mondayOf` (import it from `./habit-rules`, or move it to `dates.ts` if it isn't exported).
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(flow): timer rules`.

### Task 3: Server (`src/server/flow.ts`)

**Interfaces:**
- Consumes: everything from Task 2.
- Produces:
  ```ts
  export type FlowSessionView = { id: string; label: string | null; taskId: string | null; listId: string | null; eventId: string | null; focusMinutes: number; breakMinutes: number; startedAt: string; pausedAt: string | null; pausedMs: number; endedAt: string | null; minutes: number | null; source: "TIMER" | "MANUAL" };
  export type FlowSummary = {
    now: string; today: string;
    prefs: { focusMinutes: number; breakMinutes: number; dailyGoal: number; timeZone: string };
    active: FlowSessionView | null;
    breakEndsAt: string | null;                 // latest ended session's, only if in the future
    last: FlowSessionView | null;               // latest ended session (for "Start next")
    todaySessions: FlowSessionView[];           // ended, started today, oldest first
    todayMinutes: number;
    week: ReturnType<typeof weekStats>;
    planned: { id: string; title: string; taskId: string | null; startsAt: string; endsAt: string }[]; // today's FOCUS occurrences not yet ended
  };
  export function getFlowSummary(userId: string, now?: Date): Promise<FlowSummary>;
  export function startFlow(userId: string, input: { label?: string | null; taskId?: string | null; listId?: string | null; eventId?: string | null }, now?: Date): Promise<FlowSessionView>;
  export function pauseFlow(userId: string, now?: Date): Promise<void>;
  export function resumeFlow(userId: string, now?: Date): Promise<void>;
  export function finishFlow(userId: string, now?: Date): Promise<void>;   // early finish; deletes when < 1 min
  export function discardFlow(userId: string): Promise<void>;
  export function skipBreak(userId: string): Promise<void>;
  export function logFlow(userId: string, input: { startedAt: Date; minutes: number; label?: string | null; taskId?: string | null; listId?: string | null }, now?: Date): Promise<FlowSessionView>;
  export function deleteFlow(userId: string, id: string): Promise<void>;
  export function updateFlowSettings(userId: string, input: { focusMinutes: number; breakMinutes: number; dailyGoal: number }): Promise<void>;
  ```
- Rules:
  - Every function first runs a private `settleOpen(tx, userId, now)`, which applies `completeIfDue` to the open row.
  - Labels are trimmed and capped at 120 characters.
  - `startFlow` throws `"A Flow session is already running"` on an open row, including the P2002 race. It takes `focusMinutes` and `breakMinutes` from `prefs`. A `taskId` fills in `listId` from `task.listId`. An `eventId` must be the person's own event of kind FOCUS, and fills in its `taskId` and title as the label.
  - Task, list and event ids belonging to another person throw `"Not found"`.
  - `updateFlowSettings` throws `"Finish the running session first"` while a session is open.
  - `planned` uses `listEvents` and `expandOccurrences` (as in `findAndBlockSlot`) over today's range, filtered to kind FOCUS with `endsAt > now`.
  - The week query covers from `min(mondayOf(today), today − 60 days)` so the streak can look back.
- Test: `src/server/flow.test.ts`, with the same setup as `sleep.test.ts`: `NOW` is 2026-12-08 15:00Z, zone LA.

- [ ] **Step 1: Write the failing tests:**
  - Start, then pause at +5m and resume at +8m: `pausedMs` is 180000 and `active.pausedAt` is null.
  - A second `startFlow` rejects `/already running/`.
  - A summary read 40 min after a 25/5 start returns `active` null, today has 1 session of 25 min, and `breakEndsAt` is start + 30m.
  - A paused session read 5 hours later is still active.
  - `finishFlow` at +10m30s saves `minutes` 10; at +30s it deletes the row.
  - `skipBreak` clears `breakEndsAt`.
  - Starting with a `taskId` copies the task's list. Another person's task rejects `/not found/i`.
  - Starting from a FOCUS event uses its title and task. A MEETING event rejects.
  - `logFlow` rejects a future start and an overlap (including the open session), and accepts a valid one as MANUAL.
  - `deleteFlow` is per person.
  - `updateFlowSettings` rejects while a session is open, and rejects a goal of 13 through zod.
  - `planned` lists today's FOCUS event and drops one that has ended.
- [ ] **Step 2:** Run `npx vitest run src/server/flow.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement with `db.$transaction` per mutation and zod schemas for inputs.
- [ ] **Step 4:** Run the same command, then `npx vitest run src/server`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(flow): server sessions, lazy completion and planned blocks`.

### Task 4: Actions, hook, query key and FlowClock

**Files:**
- Create: `src/app/actions/flow.ts`. Each action calls `requireUser` and forwards. Mutating actions take only zod-parsed input; dates cross as ISO strings. The actions are `fetchFlow`, `startFlowAction`, `pauseFlowAction`, `resumeFlowAction`, `finishFlowAction`, `discardFlowAction`, `skipBreakAction`, `logFlowAction`, `deleteFlowAction` and `saveFlowSettings`.
- Modify: `src/components/query-keys.ts`. Add `flow: (userId) => ["flow", userId]` next to `sleep`.
- Create: `src/components/fern/hooks/flow.ts`. `useFlow()` returns `{ summary, offsetMs, start, pause, resume, finish, discard, skip, log, remove, settings, refresh }`.
  - Its key is `[...qk.flow(userId), today]`, with `refetchOnWindowFocus: true` and `refetchInterval` 60 s.
  - `offsetMs` is `Date.parse(summary.now) − Date.now()` at fetch time.
  - Pause, resume and skip patch the cache optimistically and roll back on error.
  - A start rejected with "already running" refetches without a toast. Other errors toast "Could not update Flow. Please try again."
- Create: `src/lib/fern/flow-clock.ts`, pure and testable:
  ```ts
  export function shouldAnnounce(kind: "end" | "break", sessionId: string, store: Pick<Storage, "getItem" | "setItem">): boolean; // key `fern.flow.announced.${kind}.${sessionId}`; true once
  export function titleFor(remainingMs: number | null, onBreak: boolean, base: string): string; // "18:42 · Flow", "Break 3:12 · Flow", or base
  ```
- Create: `src/components/fern/flow-clock.tsx`. `FlowClock` runs a 1 s `setInterval` only while `active` or the break is live.
  - It exposes `useFlowNow()` through a small context provider, `FlowTickProvider`, which wraps `AppShell`'s children so the sidebar, top bar, Today and `/flow` all read one tick.
  - At remaining 0, and when `shouldAnnounce("end")` is true, it plays the WebAudio chime (two sine notes, 0.6 s), shows the notification "Flow session done" with body `Break until ${fmt(...)}`, tag `fern-flow` and `data.url` `/flow`, then calls `refresh()`.
  - At the end of the break, with `shouldAnnounce("break", last.id)`, it notifies "Break's over" with body "Start your next Flow session when you're ready."
  - It sets `document.title` with `titleFor`, and restores the base title on unmount.
- Modify: `src/app/(app)/layout.tsx`. Mount `<FlowClock />` in `Guard` next to `<SleepReminder />`. Modify: `src/components/fern/app/shell.tsx` to wrap with `FlowTickProvider`.
- Test: `src/lib/fern/flow-clock.test.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `shouldAnnounce` returns true and then false for the same id and kind, true for another id, and keeps `end` and `break` apart.
  - `titleFor(1_122_000, false, "Fern")` is `"18:42 · Flow"`; `titleFor(192_000, true, "Fern")` is `"Break 3:12 · Flow"`; `titleFor(null, false, "Fern")` is `"Fern"`.
- [ ] **Step 2:** Run `npx vitest run src/lib/fern/flow-clock.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** Run `npx vitest run src/lib/fern/flow-clock.test.ts && npx tsc --noEmit`. Expected: PASS and no type errors.
- [ ] **Step 5:** Commit `feat(flow): actions, hook and the ticking clock`.

### Task 5: The Flow page and app registration

**Files:**
- Modify:
  - `src/lib/fern/types.ts`: add `"flow"` to `ViewKey`.
  - `src/lib/fern/data.ts`: `NAVMETA.flow = ["Flow", "timer"]`, and insert `["flow","Flow","timer"]` into `SIDEBAR_NAV` before habits.
  - `src/lib/fern/sidebar.ts`: Track becomes `["flow","habits","sleep","money"]`.
  - `src/lib/fern/intros.ts`: add `"flow"` before habits in `INTRO_PAGES`, with a Flow intro of 3 stops whose targets are `flow-timer`, `flow-lists` and `flow-today`.
  - `src/components/fern/store.tsx`: quick-find `["Go to Flow","flow"]`, plus a palette command "Start a Flow session", which navigates to `/flow?start=1`.
  - `src/proxy.ts`: add `"/flow/:path*"`.
  - `src/components/fern/onboarding/steps.tsx`: "Eight pages" becomes "Nine pages".
  - `src/components/fern/onboarding/shell-preview.tsx`: add Flow under Track.
- Modify: `src/components/fern/icon.tsx`. Add a `timer` icon (stopwatch: a circle with a hand and a top stem), if there's no such icon yet.
- Modify: `src/components/fern/app/shell.tsx`:
  - The sidebar count for `flow` is `clockLabel(remaining)` while a session is open (with a `live` class); otherwise `todaySessions.length`, or `""` at 0.
  - The top bar gets a `● 18:42` pill (or `Break 3:12`), a link to `/flow`, before the bell, only when a session is open or a break is live.
- Create: `src/app/(app)/flow/page.tsx`, the same as `sleep/page.tsx`, rendering `FlowView`.
- Create: `src/components/fern/app/flow.tsx` with `FlowView`:
  - **Timer card** (`data-tour="flow-timer"`): an SVG ring with progress = elapsed/total, the big `clockLabel`, and preset buttons (disabled while a session is open). It has a "Working on" input, saved as the label on Start, and a task `<select>` of open tasks; picking one sets the task. Its buttons are Start, Pause/Resume, Finish early, Discard and Full screen. On a break it is teal and reads "Break · m:ss" with Skip break, then "Start next" (the same label, task and list as `last`).
  - **List tiles** (`data-tour="flow-lists"`): one per list from the store, which starts with `listId`.
  - **Planned:** each row shows its time, title and Start (`eventId`), plus "+ Plan a session", which calls `openEvent` with kind focus starting at the next half hour and lasting 30 min.
  - **Today** (`data-tour="flow-today"`): goal dots (`●●○○ 2 of 4`), session rows (time, `fmtDuration`, label, delete) and "+ Log a past session", which opens `FlowLogDialog` (start time today and a minutes field, 1 to 180, with label).
  - **This week:** total, sessions, streak and 7 day bars (Mon to Sun), with minutes by list using list colours and "No list".
  - **Full screen** is a fixed overlay with the ring and controls only. Esc or "Back" closes it, and the timer keeps running.
  - `/flow?start=1` starts a session once on load, then replaces the URL with `/flow`, like `sleep?bed=1`.
  - The settings row has the daily goal select (1 to 12).
- Modify: `src/app/fern.css` with `.fl-*` styles, matching `.sl-*` and `.mn-card` patterns, with teal for breaks.
- Test: `src/lib/fern/sidebar.test.ts`. Update the expectations so Track is `["flow","habits","sleep","money"]` and `HIDEABLE_PAGES` contains `"flow"`.

- [ ] **Step 1:** Update the sidebar tests and add an intros test asserting that `INTRO_PAGES` includes `"flow"` and that its intro has 3 stops.
- [ ] **Step 2:** Run `npx vitest run src/lib/fern/sidebar.test.ts src/lib/fern/intros.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** Run `npx vitest run && npx tsc --noEmit && npx eslint src`. Expected: all green.
- [ ] **Step 5:** Commit `feat(flow): the Flow page, sidebar entry and top-bar countdown`.

### Task 6: Today

**Files:**
- Modify: `src/lib/fern/today-ui.ts`. `TimelineEntry.kind` gains `"flow"`. Add an exported helper:
  ```ts
  export function flowEntries(sessions: { id: string; startedAt: string; minutes: number; label: string | null }[], tz: string): TimelineEntry[];
  // key `flow-${id}`, kind "flow", minutes = local minutes of startedAt, title "Flow session",
  // sub `${fmtDuration(minutes)}` + (label ? ` · ${label}` : ""), color EVENT_COLOR.focus, done true
  ```
- Modify: `src/components/fern/app/today.tsx`:
  - Merge `flowEntries(summary.todaySessions)` into the timeline in minute order.
  - `TimelineRow` renders a `flow` entry with the timer icon and no toggle.
  - Add a `FlowBar` above the Your day card with three states:
    - Idle: `Flow · 25 min focus, 5 min break`, the preset buttons and Start.
    - Running: the countdown, the label, a progress bar, Pause/Resume, Open (to `/flow`) and Finish.
    - Break: "Break · m:ss left", Skip.
  - Add the chip `<b>{fmtDuration(todayMinutes)}</b> in flow` when `todayMinutes > 0`.
- Test: `src/lib/fern/today-ui.test.ts`.

- [ ] **Step 1: Write the failing test.** `flowEntries` for a session starting `2026-12-08T22:05:00Z` in LA (2:05 PM), 25 min, label "Report", returns `minutes` 845, title `"Flow session"`, sub `"25m · Report"` and `done` true. A null label gives sub `"25m"`.
- [ ] **Step 2:** Run `npx vitest run src/lib/fern/today-ui.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run && npx tsc --noEmit && npx eslint src`. Expected: all green.
- [ ] **Step 5:** Commit `feat(flow): Flow bar, sessions in Your day and the in-flow chip on Today`, then push `feat/sleep-tracker`.
