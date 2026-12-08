# Flow timer: design

Date: 2026-12-08 · Mockup: the "Focus" artboard on the canvas "Fern: focus timer + study ideas" (drawn as "Focus"; the timer is now called **Flow**)

## Why

The owner wants a Pomodoro-style timer for any kind of work, not only study, modelled on Frint. Its main job is keeping you on track **in the moment**: a countdown you can always see, which tells you when to stop and when to start again. Keeping a record of the sessions comes second, and that record is shown inside Fern's existing screens.

## Naming

The timer is called **Flow**. Today already has a **Focus** card (tasks due today), and the calendar already has "Focus" blocks (Block time), so the owner asked for a different name. The copy uses "Flow" (sidebar, page title), "Flow session" (a single session) and "in flow" (time spent). Today's Focus card and Block time are not renamed.

## Goals

- **A dedicated Flow page**, laid out like Frint and drawn in Fern's style:
  - a big timer card
  - list tiles to start a session straight away
  - Planned sessions
  - Today's log
  - This week
- **The countdown is visible everywhere while a session runs:**
  - the sidebar count for Flow shows `18:42`
  - the top bar shows a `● 18:42` pill that links to `/flow`
  - the browser tab title shows it
- **The timer keeps counting across page changes, reloads, tabs and devices.** The server holds the running session.
- **The end of a session is noticeable:**
  - a short chime
  - a notification, when notifications are on and Fern is open
  - then the break, then "Start next"
- **Today stays about the whole day.** It gains one slim Flow bar above Your day, Flow sessions as rows in Your day, and an "in flow" chip. Nothing else on Today changes.

## Non-goals (v1)

- Long breaks after every 4 sessions, custom lengths beyond the three presets, and ambient sounds.
- Blocking websites or apps.
- Push notifications with Fern closed. This is the same constraint as sleep: `public/sw.js` only notifies while Fern is open.
- A stats dashboard beyond "This week".

## Anti-goals

- **Taking over Today.**
- **Guilt copy** (no "You broke your streak!").
- **Sessions that run on with nobody there.** The next session never starts by itself.

## Approaches considered

- **A. The timer lives only in the browser** (localStorage), and only finished sessions are saved. *Rejected:* a second tab or the phone would not see the running timer, and a session finished while the tab was closed would be lost.
- **B. The server stores the running session** (start time plus paused time), and every client derives the countdown from it. *Chosen.* A reload, a second tab and another device all agree. A session whose time ran out while Fern was closed is completed when it is next read, so nothing is lost.
- **C. Flow sessions as calendar events** (kind FOCUS). *Rejected:* events are planned time, but a session's length is only known once it ends, and pausing does not fit an event. Planned sessions do stay as events (see Planned).

## Data

A new model, in migration `20261209010000_flow` (named so it sorts after the sidebar migration):

```prisma
model FlowSession {
  id           String     @id @default(uuid())
  userId       String
  user         User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  /// What you're working on; optional free text.
  label        String?
  taskId       String?
  task         Task?      @relation(fields: [taskId], references: [id], onDelete: SetNull)
  listId       String?
  list         List?      @relation(fields: [listId], references: [id], onDelete: SetNull)
  /// The Block time event it was started from, if any.
  eventId      String?
  event        Event?     @relation(fields: [eventId], references: [id], onDelete: SetNull)
  /// Planned length and the break that follows, in minutes.
  focusMinutes Int
  breakMinutes Int
  startedAt    DateTime   @db.Timestamptz(3)
  /// Set while paused.
  pausedAt     DateTime?  @db.Timestamptz(3)
  /// Paused time so far, not counting a pause still in progress.
  pausedMs     Int        @default(0)
  /// Null while running or paused.
  endedAt      DateTime?  @db.Timestamptz(3)
  /// Minutes actually spent in flow; set when the session ends.
  minutes      Int?
  /// The end of the break after this session; cleared by Skip break.
  breakEndsAt  DateTime?  @db.Timestamptz(3)
  source       FlowSource @default(TIMER) // TIMER, MANUAL
  createdAt    DateTime   @default(now()) @db.Timestamptz(3)
  @@index([userId, startedAt])
}
```

**Database checks:**
- `focusMinutes` is between 1 and 180.
- `breakMinutes` is between 0 and 60.
- `pausedMs >= 0`.
- `endedAt IS NULL OR endedAt >= startedAt`.
- `minutes IS NULL OR minutes BETWEEN 1 AND 180`.
- A partial unique index `ON "FlowSession"("userId") WHERE "endedAt" IS NULL` allows **at most one open session per person**. Starting a second session in another tab is rejected, and the client shows the running one.

**New fields on `Preference`:**
- `flowFocusMinutes Int @default(25)` and `flowBreakMinutes Int @default(5)`: the last preset used.
- `flowDailyGoal Int @default(4)`, with a check from 1 to 12.

**Presets:** 25/5, 50/10 and 15/3. A preset can only be changed while no session is open.

## Rules

These are pure functions in `src/lib/fern/flow.ts`, unit-tested.

- **Elapsed time:** `elapsed(s, now) = (pausedAt ?? now) − startedAt − pausedMs`. The time left is `focusMinutes·60s − elapsed`, clamped at 0.
- **Lazy completion:** an open session whose time is up is completed by any server read or write:
  - `endedAt = startedAt + pausedMs + focusMinutes`
  - `minutes = focusMinutes`
  - `breakEndsAt = endedAt + breakMinutes`

  This covers a timer that ran out while Fern was closed. A paused session never completes on its own.
- **Finish early** saves the session at the minutes actually spent, rounded down, with the break starting now. Under 1 minute there's nothing worth keeping, so the session is deleted instead.
- **Discard** deletes the open session.
- **The break** is `breakEndsAt` on the latest ended session, if it is in the future. Skip break clears it. Once it passes, the card shows "Start next", which starts a session with the same label, task and list.
- **Which day a session counts for:** the day of `startedAt` in the person's zone.
- **Week:** Monday to Sunday, using `mondayOf` like Habits.
- **Streak:** consecutive days, up to today, with at least one session. Today not having one yet doesn't break the streak.

## Server and API

- **`src/server/flow.ts`** (`server-only`):
  - `getFlowSummary(userId, now)` completes any overdue session first, then returns:
    - `active` (open session plus server `now`, so clients can correct for a clock offset)
    - `breakEndsAt`
    - `today` (sessions, minutes, goal)
    - `week` (minutes per day, total, session count, streak, minutes per list)
    - `planned` (today's FOCUS events that haven't ended)
    - `prefs`
  - `startFlow(userId, { label?, taskId?, listId?, eventId? })` uses the saved preset. A linked task fills in `listId` from the task's list, and a linked event fills in its task and title. It throws when a session is already open.
  - `pauseFlow`, `resumeFlow`, `finishFlow` (early), `discardFlow` and `skipBreak` act on the person's own open or latest session.
  - `logFlow(userId, { startedAt, minutes, label?, taskId?, listId? })` adds a MANUAL session. It can't be in the future or overlap another session, including the open one. Starting from a recurring Block time event links the series (`eventId` is the series id).
  - `deleteFlow(userId, id)`.
  - `updateFlowSettings(userId, { focusMinutes, breakMinutes, dailyGoal })`.
- **`src/app/actions/flow.ts`:** zod-validated actions, in the same pattern as sleep.
- **`src/components/fern/hooks/flow.ts`:** `useFlow()` with the key `qk.flow(userId)` and optimistic pause, resume and skip. It refetches on window focus and when the tab becomes visible.

## The ticking clock

`FlowClock`, mounted once in the app layout like `SleepReminder`:
- It ticks once a second, only while a session is open, and offsets by the server's clock (`now` from the summary).
- It feeds the sidebar count, the top-bar pill and `document.title` (`18:42 · Flow`).
- When the time runs out:
  - it plays a WebAudio chime, with no asset file
  - it shows a notification, "Flow session done · Break until 3:35 PM", with tag `fern-flow`
  - it calls `finishFlow` through a refetch (the server completes the session lazily)
- When the break ends it notifies once: "Break's over".
- A `localStorage` key per session id stops a second tab from chiming again.

## Screens

- **`/flow` page.** "Flow" is the first item in the sidebar's **Track** group, before Habits. It is hideable, so it gets a Settings → Sidebar switch automatically, and the proxy matcher covers `/flow/:path*`.
  - **The timer card:**
    - a ring and a big countdown, in the accent colour while focusing and teal on a break
    - the preset buttons
    - a "Working on" field, with a task picker and list chips
    - Start, Pause or Resume, Finish early and Discard
    - Full screen, which hides the app around the ring; Esc exits
  - **"Or start right away on a list":** a tile for each of your lists. Clicking one starts a session tagged to that list.
  - **Planned:** today's FOCUS events that haven't ended, each with Start, plus "+ Plan a session", which opens the existing event dialog with kind FOCUS.
  - **Today:** the goal shown as dots (`●●○○ 2 of 4`), the list of sessions (time, length, label, delete) and "+ Log a past session".
  - **This week:** total time in flow, session count, streak, a bar per day, and minutes per list.
- **Today:**
  - **The Flow bar, above Your day.**
    - Idle: `◷ Flow · 25 min focus, 5 min break   [25/5][50/10][15/3]  [Start]`.
    - Running: the countdown, the label, a progress bar, Pause, Open and Finish.
    - On a break: "Break · 3:12 left · Skip".
  - **Your day** gains a timeline row for each finished session: `2:05 PM · Flow session · 25 min · Writing report`.
  - **A chip** shows `**50m** in flow` once today has at least one session.
- **Sidebar count:** the countdown while a session is open, otherwise today's session count, or blank when it's 0.
- **Quick find:** "Go to Flow" and "Start a Flow session".
- **Intro:** a Flow `PageIntro` with 3 stops (timer, list tiles, today's log).
- **Onboarding copy:** "Eight pages" becomes "Nine pages", and the shell preview gains Flow.

Times are shown with `fmt` in 12-hour format, and durations with `fmtDuration`.

## Tests

- **Unit tests** for `flow.ts`:
  - elapsed time with and without pauses
  - lazy completion, and that a paused session never completes
  - finish early, including dropping a session under a minute
  - the break window
  - the streak, the week buckets, and the day across a zone boundary
- **Server tests** against `fern_test`:
  - start, pause, resume and finish
  - a second open session is rejected
  - overdue completion on read
  - log rejects a future or overlapping session
  - delete is per person
  - settings bounds
  - a task fills in its list
- **Constraint tests** for the new checks and the partial unique index.
- **Sidebar and preferences tests** updated for the new page.

## Left to the builder

- Ring and chime details, CSS class names (`.fl-*`), and the exact intro wording.
- How the task picker on the timer card looks, reusing an existing picker if there is one.
