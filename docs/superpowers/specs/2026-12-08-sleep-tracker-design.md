# Sleep tracker: design

Date: 2026-12-08 · Mockup: the "Sleep" and "Today" artboards on the canvas "Fern: focus timer + study ideas"

## Why

The owner wants Fern to help with sleep in two ways:
- **How much sleep you owe** (sleep debt).
- **How consistent your schedule is.**

It has to be engaging and nearly effortless to log. Fern is a web app, so it cannot read a phone's or watch's sleep data. Logging therefore has to be guessed well and confirmed in one tap.

## Goals

- **Log a night in one tap.** A pre-filled morning check on Today ("Dec 7, 10:35 PM → Dec 8, 6:58 AM · 8h 23m · Looks right") that you can adjust in 15-minute steps.
- **Make bedtime exact when you want.** A **Going to bed** button that records the moment.
- **Show what you owe:** sleep debt over the last 14 nights against your sleep need.
- **Give one concrete target for tonight:** "Bed by 10:15 PM", which pays back up to 45 min.
- **Show consistency:** an in-bed-on-time streak, how much your bedtime varies, how much later weekends are, and a 14-night chart of when you slept.
- **Keep Today intact:** every card stays, and sleep adds one slim row in the morning and one chip.

## Non-goals (v1)

- Wearable sync (Oura, Fitbit, Withings), iOS Shortcut webhooks, and Apple Health.
- Sleep quality scores, naps, and sleep stages.
- Server push. See Constraint 1.

## Anti-goals

- **Guilt-trip copy.** No "You failed" or red shame states.
- **More than one tap a day to log.**
- **Precision Fern doesn't have,** such as quality percentages based on manually entered times.

## Constraints found in the code

1. **Notifications only fire while Fern is open.** `public/sw.js` states that reminders need Fern open, because there is no server push. So the 9:45 PM wind-down notification only appears if a Fern tab or the installed app is open. For v1, every "Going to bed" entry point therefore also exists inside the app:
   - **The notification itself,** when Fern is open. It has an action button where the browser supports notification actions (Chrome, Edge, Android). Elsewhere, tapping it opens `/sleep`.
   - **An evening row on Today** (from 8 PM): "Bed by 10:15 PM · Going to bed".
   - **A button on the Sleep page.**

   Real background push (VAPID keys, push subscriptions, a scheduled sender) is a later project.
2. **Fern already shows 12-hour times** (`fmt` in `src/lib/fern/utils.ts`). Sleep uses `fmt` and shows dates as "Dec 7".

## Approaches considered

- **A. Reuse Habits.** Make sleep a habit with a target of 8 and the unit "hours". *Rejected:* it records how long you slept but not when, and consistency is half the point. It also can't represent a night that crosses midnight.
- **B. A dedicated sleep model with in-app capture plus a pre-filled guess.** *Chosen.* Option 1 (the morning confirm) plus option 2 (Going to bed) from the discussion.
- **C. Webhooks and wearables first.** *Deferred:* setup work for the person, and no use to someone without a device.

## Data

New Prisma models, migration `20261208240000_sleep`:

```prisma
model SleepNight {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  /// The day you woke up, in your zone. One night per wake day.
  wakeOn    DateTime @db.Date
  asleepAt  DateTime @db.Timestamptz(3)
  awakeAt   DateTime @db.Timestamptz(3)
  /// GUESS_CONFIRMED (one tap) or EDITED (adjusted before saving). Only for later tuning.
  source    SleepSource @default(GUESS_CONFIRMED)
  createdAt DateTime @default(now()) @db.Timestamptz(3)
  updatedAt DateTime @updatedAt @db.Timestamptz(3)
  @@unique([userId, wakeOn])
}

/// Moments that feed the morning guess. Pruned after 30 days.
model SleepSignal {
  id     String          @id @default(uuid())
  userId String
  user   User            @relation(fields: [userId], references: [id], onDelete: Cascade)
  kind   SleepSignalKind // BED_TAP, ACTIVE
  at     DateTime        @db.Timestamptz(3)
  @@index([userId, at])
}
```

New fields on `Preference`:
- `sleepNeedMinutes Int @default(480)`
- `wakeMinutes Int @default(420)`: target wake time, 7:00 AM.
- `sleepReminder Boolean @default(true)`

Database checks, matching the repo's existing `constraints` tests:
- `awakeAt > asleepAt`
- a night is at most 16 hours long
- `sleepNeedMinutes` is between 240 and 720
- `wakeMinutes` is between 0 and 1439

## How the guess works

This is pure logic in `src/lib/fern/sleep.ts`, unit-tested with time zones and DST.

**Bedtime** is chosen in this order:
1. A `BED_TAP` between 6 PM and 6 AM before the wake day, plus 20 minutes to fall asleep.
2. Otherwise the last `ACTIVE` signal in that window.
3. Otherwise the median bedtime of the last 7 logged nights.
4. Otherwise 11:00 PM.

**Wake time** is chosen in this order:
1. The first `ACTIVE` signal after 4 AM on the wake day.
2. Otherwise the median wake time of the last 7 logged nights.
3. Otherwise the wake target.

**Clamping:** the wake time is never in the future, and the night is never longer than 16 hours.

**How `ACTIVE` signals are recorded:** a throttled client ping, `recordActivity()`, sends at most one every 10 minutes while a Fern tab is visible. The server stores it only between 6 PM and noon in the person's zone, since only those hours feed the guess. A tap on "Going to bed" writes `BED_TAP`.

## Numbers

All pure, in `sleep.ts`.

- **Debt:** `max(0, Σ(need − slept))` over logged nights in the last 14 wake days. Nights without a log are not counted, which avoids punishing anyone for forgetting to log.
- **Tonight's target:** `bed = wake target − need − min(45, debt)`.
- **On-time streak:** consecutive logged nights, most recent first, where `asleepAt ≤ target bedtime + 30 min`. The target bedtime used is `wake − need`.
- **Bedtime spread:** the standard deviation of bedtime in minutes, measured as minutes after 6 PM so midnight doesn't break it.
- **Weekend drift:** the mean Fri and Sat night bedtime minus the mean of other nights. It is shown only when each side has at least 2 nights.

## Screens

- **Morning row on Today**, under the chips. It shows from 4 AM until noon while last night is unlogged:
  - Content: "Good morning. Slept about this long?", then "Dec 7, 10:35 PM → Dec 8, 6:58 AM", with − and + for each time, the length, and **Looks right**.
  - After saving, it collapses to "✓ Slept 8h 23m · you owe 8h 27m · tonight, bed by 10:15 PM · Sleep" until noon.
  - A dismiss **×** hides it for that day without logging.
- **Evening row on Today**, from 8 PM until midnight when no tap has been recorded: "Bed by 10:15 PM · Going to bed".
- **Chip on Today:** "**8h 23m** slept", once the night is logged.
- **The `/sleep` page,** a new sidebar item between Calendar and Habits whose count shows last night's length:
  - "You owe", "Tonight" and consistency cards (streak, spread, weekend drift), as in the mockup.
  - The 14-night chart: bars from asleep to awake over a target band, weekend nights in amber, and an unlogged night as a dashed outline. Clicking a bar opens an edit dialog for that night, with times, date and delete.
  - **Log a night**, for back-filling a missed night.
  - Settings link: sleep need, wake time, wind-down reminder on or off.
- **Wind-down notification** 30 min before the target bedtime, only while Fern is open and only if notifications are on. It uses `showNotification`. The service worker gets `notificationclick` handling for `action === "bed"`, which posts to the server action through an open Fern window (`postMessage`). Without an open window, it opens `/sleep?bed=1`, and the page records the tap on load.

## Server and API

- **`src/server/sleep.ts`** (`import "server-only"`):
  - `getSleepSummary(userId, today)` returns the last 14 nights, tonight's target, debt, streak, spread, drift and the morning guess.
  - `saveNight(userId, input)` validates and upserts by wake day.
  - `deleteNight(userId, id)`.
  - `recordSignal(userId, kind, at)`, which skips `ACTIVE` signals outside 6 PM to noon, throttles, and prunes signals older than 30 days.
  - `updateSleepSettings(userId, input)`.
- **`src/app/actions/sleep.ts`:** server actions with zod validation, in the same pattern as habits.
- **`src/components/fern/hooks/sleep.ts`:** a TanStack Query hook with the key `qk.sleep(userId)`.

## Tests

- **Unit tests** for `sleep.ts`:
  - each step of the guess order
  - clamping
  - nights that cross midnight
  - DST days, both a skipped and a repeated hour
  - debt with missing nights
  - target with the 45-minute cap
  - streak, spread and drift
- **Server tests on the test database:**
  - upsert per wake day
  - one user can't touch another user's nights
  - the database checks reject bad rows
  - signal window, throttle and pruning
- **Component logic:** when the morning and evening rows show or hide.

## Left to the builder

- Icon choice (moon), and exact copy beyond what's above.
- Chart rendering (plain CSS bars, as in the mockup).
- Whether Settings gets its own Sleep section or the settings stay on the Sleep page.
