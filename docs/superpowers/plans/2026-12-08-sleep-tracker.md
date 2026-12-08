# Sleep Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log a night of sleep in one tap from a pre-filled morning guess, record bedtime with a "Going to bed" tap, and show sleep debt, tonight's target and consistency on a new Sleep page and on Today.

**Architecture:** There are three layers:
- **Pure logic** in `src/lib/fern/sleep.ts`: the guess, debt, target, streak, spread and drift. Fully unit-tested.
- **A server module** `src/server/sleep.ts`: Prisma reads and writes, plus a summary that calls the pure logic.
- **The UI:** server actions, a TanStack Query hook, a `/sleep` page, rows on Today, and the wind-down notification.

**Tech Stack:** Next.js 16.5 (app router, server actions), Prisma 7 + Postgres, TanStack Query, vitest with a real test database (`.env.test`, localhost fern_test).

**Spec:** `docs/superpowers/specs/2026-12-08-sleep-tracker-design.md`

## Global Constraints

- **Times** are shown in 12-hour format via `fmt(minutes)` from `src/lib/fern/utils.ts`. Dates are shown as "Dec 7".
- **Defaults:**
  - sleep need 480 min
  - wake target 420 (7:00 AM)
  - wind-down reminder on
  - fall-asleep allowance 20 min
  - payback cap 45 min a night
  - debt window 14 wake days
  - on-time slack 30 min
- **Windows, in the person's zone:**
  - bedtime signals count from 6 PM to 6 AM before the wake day
  - wake signals count from 4 AM on the wake day
  - `ACTIVE` signals are stored only from 6 PM to noon
  - the morning row shows 4 AM to noon
  - the evening row shows 8 PM to midnight
- **Limits:**
  - a night is at most 16 h
  - `sleepNeedMinutes` is 240 to 720
  - `wakeMinutes` is 0 to 1439
  - signals are pruned after 30 days
  - `ACTIVE` signals are throttled to one per 10 min
- **Every `src/server/*.ts` file starts with `import "server-only";`.** Server actions call `requireUser()` and validate with zod, as in `src/app/actions/habits.ts`.
- **Copy is never guilt-tripping.** No "failed" or shame language.
- **Commits** carry no tool attribution trailer (the repo hook blocks it). Never open a PR unless asked.
- **Run DB commands only against localhost fern_test,** never the Neon URLs in `.env`.

## Review Focus

1. **A night that crosses DST** (US spring-forward, 2026-03-08 in America/New_York). The length must be real elapsed time (the instants subtracted), not wall-clock arithmetic. Tested in Task 2.
2. **Someone in UTC+13 or UTC−10.** The wake day and the 6 PM / 4 AM windows must use the person's zone, not the server's. Tested in Tasks 2 and 3 with Pacific/Auckland.
3. **Saving the same night twice** (double tap, two tabs). It must upsert one row per wake day, not create a duplicate or throw. Tested in Task 3.
4. **A guessed wake time later than "now"** (opening Fern at 5:10 AM when your usual wake time is 7:00 AM). It is clamped to now. Tested in Task 2.
5. **Editing a night into nonsense** (awake before asleep, or longer than 16 h). Rejected with a clear error, never stored. Tested in Tasks 1 and 3.

---

### Task 1: Schema, migration and database checks

**Files:**
- Modify: `prisma/schema.prisma`, adding the models after `HabitLog` and the fields to `Preference` and `User`
- Create: `prisma/migrations/20261208240000_sleep/migration.sql`
- Test: `src/server/constraints.test.ts`, adding a `describe("sleep constraints")` block

**Interfaces:**
- Produces:
  - Prisma models `SleepNight` and `SleepSignal`
  - enums `SleepSource { GUESS_CONFIRMED EDITED MANUAL }` and `SleepSignalKind { BED_TAP ACTIVE }`
  - `Preference.sleepNeedMinutes Int @default(480)`, `Preference.wakeMinutes Int @default(420)`, `Preference.sleepReminder Boolean @default(true)`
  - `SleepNight`: `wakeOn @db.Date`, `asleepAt` and `awakeAt` (Timestamptz(3)), `@@unique([userId, wakeOn])`, `@@index([userId, wakeOn])`
  - `SleepSignal`: `@@index([userId, kind, at])`
  - `User` gets the back-relations `sleepNights` and `sleepSignals`

- [ ] **Step 1: Write the failing tests.** Each insert must reject with `/constraint/i`:
  - a `SleepNight` with `awakeAt <= asleepAt`
  - a `SleepNight` with `awakeAt - asleepAt` of 16 h + 1 min
  - a `Preference` with `sleepNeedMinutes` of 239 or 721
  - a `Preference` with `wakeMinutes` of -1 or 1440

  Also assert that a second `SleepNight` with the same `(userId, wakeOn)` rejects with P2002.
- [ ] **Step 2: Run** `npx vitest run src/server/constraints.test.ts -t "sleep"`. Expected: FAIL, because the models don't exist.
- [ ] **Step 3: Add the schema, then write the migration** with `npx prisma migrate dev --create-only --name sleep`, pointing `DATABASE_URL`/`DIRECT_URL` at the fern_test URL from `.env.test`. Rename the migration folder to `20261208240000_sleep`. Below the generated SQL, add raw CHECKs, following `20261206174423_app_models`:
  - `"SleepNight_order" CHECK ("awakeAt" > "asleepAt")`
  - `"SleepNight_length" CHECK ("awakeAt" - "asleepAt" <= interval '16 hours')`
  - `"Preference_sleepNeed" CHECK ("sleepNeedMinutes" BETWEEN 240 AND 720)`
  - `"Preference_wake" CHECK ("wakeMinutes" BETWEEN 0 AND 1439)`
- [ ] **Step 4: Apply and run.** Apply with `prisma migrate deploy` to fern_test, then run `npx prisma generate && npx vitest run src/server/constraints.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(sleep): sleep nights, signals and preference fields`

### Task 2: Pure sleep logic

**Files:**
- Create: `src/lib/fern/sleep.ts`
- Test: `src/lib/fern/sleep.test.ts`

**Interfaces:**
- Consumes: `zonedTimeToUtc`, `utcToZoned`, `addDays`, `diffDays` from `src/lib/fern/dates.ts`
- Produces:

```ts
export const SLEEP = { fallAsleep: 20, paybackCap: 45, windowDays: 14, onTimeSlack: 30, maxNight: 16 * 60, defaultBed: 23 * 60 } as const;
export type Night = { wakeOn: string; asleepAt: Date; awakeAt: Date };
export type SleepPrefs = { needMinutes: number; wakeMinutes: number; timeZone: string };
export const sleptMinutes: (n: Night) => number; // elapsed minutes between the instants
export function guessNight(input: { wakeOn: string; now: Date; prefs: SleepPrefs; recent: Night[]; bedTaps: Date[]; active: Date[] }): { asleepAt: Date; awakeAt: Date; bedSource: "tap" | "activity" | "usual" | "default"; wakeSource: "activity" | "usual" | "target" };
export function sleepDebt(nights: Night[], today: string, needMinutes: number): number; // minutes, >= 0
export function tonightTarget(prefs: SleepPrefs, debt: number): { bedMinutes: number; payback: number }; // bedMinutes = minutes after midnight, wrapped into 0..1439
export function onTimeStreak(nights: Night[], prefs: SleepPrefs): number;
export function bedtimeSpread(nights: Night[], tz: string): number | null; // population std dev in minutes, null if < 2 nights
export function weekendDrift(nights: Night[], tz: string): number | null; // minutes; null unless >= 2 weekend and >= 2 other nights
```

A night's weekend status comes from its **bed** day: Friday or Saturday local evenings. Bedtime minutes for spread, drift and streak are measured as **minutes after 6 PM on the evening before `wakeOn`**, so 11 PM = 300 and 1 AM = 420.

- [ ] **Step 1: Write the failing tests** (`describe("sleep")`), using `tz = "America/New_York"` unless stated:
  - `guessNight` prefers a bed tap: a tap at 22:15 local gives `asleepAt` 22:35 and `bedSource: "tap"`.
  - With no tap, the last active signal before 6 AM is used (`"activity"`). A signal at 7 PM on the wake day is ignored.
  - With no signals, it uses the median of `recent` bedtimes (`"usual"`). With no history it uses 23:00 (`"default"`).
  - Wake time is the first active signal at or after 4 AM on the wake day (`"activity"`). Otherwise the median recent wake time. Otherwise `prefs.wakeMinutes` (`"target"`).
  - A guessed wake time after `now` is clamped to `now`. A guessed night over 16 h has its bedtime moved to `awakeAt − 16 h`.
  - **DST:** a night from 2026-03-07 23:00 to 2026-03-08 07:00 local gives `sleptMinutes` = 420.
  - **Pacific/Auckland:** a tap at 2026-12-08T10:30Z (23:30 local) counts toward wake day `2026-12-09`.
  - `sleepDebt`: need 480 with nights of 450, 400 and 500 minutes gives 30 + 80 − 20 = **90**. A night with `wakeOn` 15 days before `today` is ignored. An all-surplus result gives **0**.
  - `tonightTarget({needMinutes: 480, wakeMinutes: 420}, 300)` gives `{ bedMinutes: 1335, payback: 45 }`, i.e. 10:15 PM. With debt 10 it gives `payback: 10, bedMinutes: 1370`.
  - `onTimeStreak`: with target bed 23:00, the newest nights at 23:20, 23:25, then 23:45 give **2**.
  - `bedtimeSpread` of bedtimes at 23:00 and 01:00 gives **60**. A single night gives `null`.
  - `weekendDrift`: Fri and Sat bedtimes at 01:00 and other nights at 23:00 give **120**. With only one weekend night it gives `null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/fern/sleep.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement the signatures above in `src/lib/fern/sleep.ts`.** Build window edges with `zonedTimeToUtc(ymd, minutes, tz)`:
  - bed window: `[zonedTimeToUtc(addDays(wakeOn,-1), 18*60), zonedTimeToUtc(wakeOn, 6*60))`
  - wake window starts at `zonedTimeToUtc(wakeOn, 4*60)`

  Medians take the lower middle value on ties.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(sleep): guess, debt, target and consistency math`

### Task 3: Server module

**Files:**
- Create: `src/server/sleep.ts`
- Test: `src/server/sleep.test.ts` (mock `@/lib/db` with `testDb`, as in `src/server/habits.test.ts`)

**Interfaces:**
- Consumes: everything Task 2 produces, and `db` from `@/lib/db`
- Produces:

```ts
export type SleepNightView = { id: string; wakeOn: string; asleepAt: string; awakeAt: string; minutes: number };
export type SleepSummary = {
  prefs: { needMinutes: number; wakeMinutes: number; reminder: boolean; timeZone: string };
  nights: SleepNightView[];              // last 14 wake days, oldest first
  lastNight: SleepNightView | null;      // wakeOn === today
  guess: { asleepAt: string; awakeAt: string; bedSource: string; wakeSource: string } | null; // null when lastNight exists
  debt: number; target: { bedMinutes: number; payback: number };
  streak: number; spread: number | null; drift: number | null;
  bedTappedTonight: boolean;             // a BED_TAP since 6 PM today
};
export async function getSleepSummary(userId: string, now?: Date): Promise<SleepSummary>;
export async function saveNight(userId: string, input: { wakeOn: string; asleepAt: Date; awakeAt: Date; source: "GUESS_CONFIRMED" | "EDITED" | "MANUAL" }): Promise<SleepNightView>;
export async function deleteNight(userId: string, id: string): Promise<void>;
export async function recordSignal(userId: string, kind: "BED_TAP" | "ACTIVE", now?: Date): Promise<boolean>; // false when skipped
export async function updateSleepSettings(userId: string, input: { needMinutes: number; wakeMinutes: number; reminder: boolean }): Promise<void>;
```

- [ ] **Step 1: Write the failing tests.** Use a person in `America/Los_Angeles` and fake timers set to `2026-12-08T15:00:00Z` (7 AM local):
  - `saveNight` twice for the same `wakeOn` leaves exactly 1 row, holding the second times.
  - `saveNight` throws `/awake/i` for `awakeAt <= asleepAt`, `/16 hours/i` for a night over 16 h, and `/future/i` when `awakeAt` is more than 5 min after now.
  - User A cannot `deleteNight` user B's night (count stays 1, no throw).
  - `recordSignal(u, "ACTIVE")` at 7 AM local is stored. A second call 5 min later returns `false` (throttled). At 2 PM local it returns `false` (outside the window).
  - `recordSignal` deletes the user's signals older than 30 days.
  - `getSleepSummary` with a tap at 22:10 local the previous evening and an `ACTIVE` signal at 6:58 AM returns `guess.asleepAt` 22:30 local, `guess.awakeAt` 6:58 local and `lastNight: null`. After `saveNight` it returns `guess: null` and `lastNight.minutes` = 508.
  - Its `nights` include only wake days from `today − 13` to `today`.
  - A person in `Pacific/Auckland` gets `today` from their own zone.
  - `updateSleepSettings` with `needMinutes: 900` throws (zod or the database check), and valid values persist.
- [ ] **Step 2: Run** `npx vitest run src/server/sleep.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The person's zone comes from `Preference`, falling back to "UTC" if it's missing.
  - `saveNight` validates with zod plus the checks above, derives `wakeOn` from `awakeAt` in the person's zone (the input `wakeOn` must match it), and upserts on `userId_wakeOn`.
  - `recordSignal` prunes with `deleteMany({ at: { lt: now − 30d } })` on every call.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(sleep): server reads, writes and summary`

### Task 4: Actions, query hook and activity ping

**Files:**
- Create: `src/app/actions/sleep.ts`, `src/components/fern/hooks/sleep.ts`, `src/components/fern/activity-ping.tsx`
- Modify:
  - `src/components/query-keys.ts`: add `sleep: (userId: string) => ["sleep", userId] as const`
  - `src/app/(app)/layout.tsx`: render `<ActivityPing />` beside the other sync components
- Test: `src/components/fern/activity-ping.test.ts`

**Interfaces:**
- Consumes: Task 3's exports
- Produces:
  - Server actions `fetchSleep()`, `logNight(input)`, `removeNight(id)`, `goingToBed()`, `pingActivity()` and `saveSleepSettings(input)`. Dates cross the wire as ISO strings and are parsed with zod `z.iso.datetime()`.
  - `useSleep()` returns `{ summary, isLoading, log(input), remove(id), bed(), settings(input) }`.
  - `shouldPing(lastPingAt: number | null, now: number, visible: boolean): boolean` (exported from `activity-ping.tsx`): true when visible and 10 or more minutes since the last ping.
- [ ] **Step 1: Write the failing test** for `shouldPing`:
  - `(null, t, true)` gives true
  - `(t, t + 9*60_000, true)` gives false
  - `(t, t + 10*60_000, true)` gives true
  - `(null, t, false)` gives false
- [ ] **Step 2: Run** `npx vitest run src/components/fern/activity-ping.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The actions, mirroring `src/app/actions/habits.ts`.
  - The hook, mirroring `hooks/habits.ts`: invalidate `qk.sleep` on success, and toast "Could not save your sleep. Please try again." on error.
  - `ActivityPing`: on mount, on `visibilitychange` and every 60 s, it calls `pingActivity()` when `shouldPing` allows. The last ping time is kept in a ref. It renders nothing.
- [ ] **Step 4: Run** the test plus `npx tsc --noEmit -p .`. Expected: PASS, with no type errors.
- [ ] **Step 5: Commit:** `feat(sleep): actions, query hook and activity ping`

### Task 5: Sleep page and sidebar entry

**Files:**
- Create: `src/app/(app)/sleep/page.tsx`, `src/components/fern/app/sleep.tsx`, `src/components/fern/app/sleep-dialog.tsx`
- Modify:
  - `src/lib/fern/types.ts`: add `"sleep"` to `ViewKey`
  - `src/lib/fern/data.ts`: add `["sleep", "Sleep", "moon"]` to `SIDEBAR_NAV`, after calendar
  - `src/components/fern/app/shell.tsx`: add `sleep` to the counts (last night's length via `fmtDuration`, else `""`)
  - `src/proxy.ts`: add `"/sleep/:path*"` to the matcher
  - `src/lib/fern/intros.ts`: add `"sleep"` only if `INTRO_PAGES` requires every view (check its test)
  - `src/app/fern.css`: add `.sl-*` styles using the existing variables
- Test: `src/lib/fern/sleep.test.ts`, adding `fmtDuration` and `chartBar` tests

**Interfaces:**
- Consumes: `useSleep()` from Task 4
- Produces:
  - `fmtDuration(minutes: number): string`, so 503 gives `"8h 23m"` and 45 gives `"45m"`
  - `chartBar(night: Night, tz: string): { top: number; height: number }`, as fractions of a 9 PM to 11 AM axis
  - both added to `src/lib/fern/sleep.ts`
- [ ] **Step 1: Write the failing tests:**
  - `fmtDuration(503) === "8h 23m"`, `fmtDuration(45) === "45m"`, `fmtDuration(480) === "8h 00m"`
  - `chartBar` for 23:00 to 07:00 local gives `{ top: 2/14, height: 8/14 }`
  - a bedtime before 9 PM clamps `top` to 0, and a wake time after 11 AM clamps the bottom to 1
- [ ] **Step 2: Run** `npx vitest run src/lib/fern/sleep.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement the two helpers and build the page to match the mockup's Sleep page section.**
  - Cards: "You owe" (`fmtDuration(debt)`, a bar, the line "Over the last 14 nights, against the {need} you need."), "Tonight" ("Bed by {fmt(bedMinutes)}", "Going to bed" button calling `bed()`), and consistency (streak, `±{spread}m`, and the weekend drift sentence only when `drift` isn't null).
  - The 14-night chart, using `chartBar`. Weekend nights are amber (`var(--warn)`) and unlogged nights are a dashed outline. Date labels are "Thu" over "Nov 26". Clicking a bar opens `SleepDialog`.
  - A **Log a night** button.
  - A settings row for sleep need (6 to 10 h in 15-min steps), wake time, and the reminder switch.
  - `SleepDialog` uses `useModal(box, true)` like the habit dialog, with date and time inputs, Save, and Delete.
  - `/sleep?bed=1`: on mount, call `bed()` once and replace the URL with `/sleep`.
- [ ] **Step 4: Run** `npx vitest run src/lib/fern/sleep.test.ts && npx tsc --noEmit -p . && npx eslint src`. Expected: all clean. Then open `/sleep` in the dev server and check that the cards and chart render with seeded nights.
- [ ] **Step 5: Commit:** `feat(sleep): Sleep page, chart, night dialog and sidebar entry`

### Task 6: Today rows and chip

**Files:**
- Create: `src/components/fern/app/sleep-today.tsx`
- Modify: `src/components/fern/app/today.tsx`: render `<SleepToday />` between `td-chips` and `td-grid`, and add the chip to `td-chips`
- Test: `src/lib/fern/sleep.test.ts`, adding `todayRow` tests

**Interfaces:**
- Consumes: `useSleep()`, `SleepSummary`
- Produces: `todayRow(summary: Pick<SleepSummary, "lastNight" | "guess" | "bedTappedTonight">, localMinutes: number, dismissed: boolean): "morning" | "logged" | "evening" | null`, added to `src/lib/fern/sleep.ts`
- [ ] **Step 1: Write the failing tests** for `todayRow`:

  | lastNight | localMinutes | dismissed | bed tapped | result |
  |---|---|---|---|---|
  | none, with a guess | 400 | no | | `"morning"` |
  | none, with a guess | 400 | yes | | `null` |
  | none, with a guess | 200 | no | | `null` (before 4 AM) |
  | logged | 600 | | | `"logged"` |
  | logged | 720 | | | `null` (noon) |
  | | 1230 | | no | `"evening"` |
  | | 1230 | | yes | `null` |
  | | 1000 | | | `null` |
- [ ] **Step 2: Run** `npx vitest run src/lib/fern/sleep.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement `todayRow` and `SleepToday`.** Copy, as in the mockup:
  - **Morning:** "Good morning. Slept about this long?", then "{Dec 7}, {fmt(bed)} → {Dec 8}, {fmt(wake)}", with − and + (15 min) on each time, `fmtDuration`, and "Looks right". It saves with `source: "EDITED"` if either time was moved, otherwise `"GUESS_CONFIRMED"`. An × dismisses it for the day (localStorage key `fern.sleep.dismissed.{userId}` = ymd).
  - **Logged:** "✓ Slept {d} · you owe {debt} · tonight, bed by {target}", with a link to `/sleep`.
  - **Evening:** "Bed by {target}" with a "Going to bed" button.
  - **Chip:** "**{d}** slept" when `lastNight` exists.
- [ ] **Step 4: Run** the test plus tsc and eslint. Expected: clean. Then check on the dev server that Today still shows Your day, Focus, Habits today, Due soon and Pages.
- [ ] **Step 5: Commit:** `feat(sleep): morning check, evening reminder row and chip on Today`

### Task 7: Wind-down notification and service worker action

**Files:**
- Create: `src/components/fern/sleep-reminder.tsx`
- Modify:
  - `public/sw.js`: in `notificationclick`, handle `event.action === "bed"`. Post `{ type: "fern:bed" }` to an open window, or open `/sleep?bed=1`.
  - `src/app/(app)/layout.tsx`: render `<SleepReminder />`
- Test: `src/lib/fern/sleep.test.ts`, adding `windDownAt` tests

**Interfaces:**
- Consumes: `showNotification` from `src/components/fern/reminder-bell.tsx`, `useSleep()`, `tonightTarget`
- Produces: `windDownAt(bedMinutes: number): number`, added to `sleep.ts`. It returns `bedMinutes − 30`, wrapped into 0 to 1439.
- [ ] **Step 1: Write the failing tests:** `windDownAt(1335) === 1305`, and `windDownAt(10) === 1420`.
- [ ] **Step 2: Run** the sleep tests. Expected: FAIL.
- [ ] **Step 3: Implement.** `SleepReminder` runs while Fern is open and checks every 30 s. It fires once per local day (localStorage key `fern.sleep.winddown.{userId}` = ymd) when:
  - `prefs.reminder` is on
  - notifications are on (the same `fern.reminders.notify` key)
  - local minutes ≥ `windDownAt(target)`
  - no bed tap has been recorded tonight

  It calls `showNotification("Time to wind down", { body: "Bed by {time} pays back {payback} of sleep.", tag: "fern-winddown", data: { url: "/sleep" }, actions: [{ action: "bed", title: "Going to bed" }] })`. It also listens for `message` events with `type === "fern:bed"` and calls `bed()`.
- [ ] **Step 4: Run** the sleep tests, tsc, eslint and the full `npx vitest run`. Expected: all pass. Then trigger the reminder by hand on the dev server, using a temporary `wakeMinutes` so the time falls now, and check that the action records a tap.
- [ ] **Step 5: Commit:** `feat(sleep): wind-down notification with a Going to bed action`

### Task 8: Final verification

- [ ] **Step 1:** Run `npx vitest run`, `npx tsc --noEmit -p .`, `npx eslint src`, and `npx next build` (with the fern_test `DATABASE_URL`). Expected: all clean.
- [ ] **Step 2:** On the dev server, go through the flow end to end: evening row, then Going to bed, then the morning row (adjust a time with −/+), then Looks right, then the logged row, the chip and the Sleep page.
- [ ] **Step 3:** Push the branch. Don't open a PR unless asked.
