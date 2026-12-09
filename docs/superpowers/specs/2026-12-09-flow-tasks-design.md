# Flow, tied to tasks

Date: 2026-12-09. Status: draft for approval.

## Intent and why

Flow is a Pomodoro-style focus timer (25/5, 50/10, 15/3). Today it is a free-standing clock: a new person sees "pick a length and press play" and has no reason to, and the owner does not see a use for it either. A Pomodoro is only useful when it is attached to one thing ("work on X for 25 minutes, then stop"). Fern already has the thing: the person's tasks.

So Flow becomes a verb on tasks. Start a focus session from a task, and when the time is up Fern asks whether the task is finished. The timer closes the loop with the task list, and each task remembers how much focus it took.

## Goals

- A **Focus** button on every open task row (Today and the Tasks page) that starts a session on that task.
- When a session on a task ends (time up, or Finish pressed early), the Flow bar becomes a prompt: "Did you finish <task>?" with **Yes, check it off**, **Another session** and **Not yet**.
- Each task shows its tally ("2 sessions, 50 min") once it has any.
- The Flow page becomes the history: time this week, time by list, time by task. The planned (Block time) card and the list tiles stay.
- Animation is fluid and calm, and respects reduced motion (see Animation).
- The intro and tour for Flow describe the new idea.

## Non-goals

- No database change. The tally is computed from existing sessions (`FlowSession.taskId`).
- No change to Block time, the MCP tools (`get_flow`, `start_flow`, `finish_flow`), presets, the chime or notifications.
- No redesign of the idle Flow bar. It keeps its preset chips and a plain Start, so a timer with no task still works.
- No new page, no goals, no streaks.

## Anti-goals (a failure even if it works)

- A prompt that blocks, nags, or has to be answered to carry on. It is dismissible and quiet.
- Any counter that turns focus time into guilt. The **daily session goal is removed** (the "n of goal" dots on the Flow page, the "Your goal" card, and its setting from the Flow UI). The stored `dailyGoal` preference stays in the database and in the MCP output; only the UI stops showing it.
- More clicks for the person who just wants a timer.

## Constraints

- Next.js 16 with `cacheComponents`: no request-time data above a Suspense boundary. Read `node_modules/next/dist/docs/` before touching routes.
- Reuse what exists: `useFlowTimer` phases (`idle`, `running`, `paused`, `break`), `startFlow({ taskId })`, `FlowSummary.last`, the shared one-second clock, framer-motion (already used in onboarding and the board).
- The server already ends a session whose time is up and starts the break; the finished session is `summary.last` and `breakEndsAt` is set. The prompt must not add a second source of truth for "ended".
- The chime and notification live in `FlowClock`, mounted once in the app layout. They fire only while Fern is open. Unchanged.

## Approaches considered

- **A. Extend the bar that exists (chosen).** Focus button on task rows; the Today Flow bar turns into the prompt; tally on task rows; Flow page becomes history. Smallest change that includes the loop back to the task list.
- **B. One floating focus dock on every page.** The running session and the prompt follow you everywhere and the Today bar goes. More consistent, but it touches the app shell and replaces something that works.
- **C. Play button and tallies only.** Quickest, but with no end prompt it is still just a timer.

Chosen: A, by the owner, 2026-12-09.

## Design

### Starting
`TaskRow` gains an icon-and-label **Focus** button for open (not done) tasks, calling `flow.start({ taskId })`. It is disabled while a session is running or paused (a break does not disable it), because `startFlow` already refuses with "A Flow session is already running". It is a real `<button>` with an `aria-label` naming the task, at least 44px tall on a phone.

`startFlow` must also default the session's label to the task's title (`label ??= task.title` when a `taskId` is given and no label was). Without it the bar says "Flow session" instead of naming the task. This is a small server change and needs a test.

### The prompt
In `FlowBar`, when the phase is `break` or `idle` and `summary.last` is a session that:
- has a `taskId`,
- ended within the last 30 minutes,
- whose task is still open (not done, not deleted), and
- has not been answered,

the bar shows the prompt instead of the plain break line. While a break is live the break countdown stays visible in the prompt, so nothing is lost.

- **Yes, check it off:** completes the task with the store's existing `toggleTask`, then the prompt closes.
- **Another session:** starts a new session on the same task with the current preset.
- **Not yet:** dismisses it.

"Answered" is remembered in `localStorage` keyed by the session id, as a convenience only: it never needs to survive, and if storage is missing the prompt may reappear within the 30 minutes. A session with only a label or a list, no task, never prompts. Finishing early with the Finish button prompts the same way, because an early finish of a minute or more also produces `last`. Under a minute the session is discarded (existing behaviour), so there is no `last` and no prompt.

The prompt lives on Today (where `FlowBar` is). Away from Today the existing chime, notification and tab-title countdown still fire, and the prompt is waiting on Today for 30 minutes.

### The tally
A new read, `taskFocus(userId, taskIds)`, returns `{ taskId, sessions, minutes }` for the given tasks, counting finished sessions (`endedAt` set) with that `taskId`. It is exposed to the client as one query (key under `qk`) that `TaskRow` reads, and is invalidated when a session finishes or is logged or deleted. A row shows "n sessions, m min" in its meta line only when n is at least 1. The Flow page's "By task" card uses the same read, top tasks this week.

### The Flow page
Keep: the timer card, Planned, the list tiles, the week chart, "+ Log a past session". Change: the "Today" card keeps the session log but drops the "n of goal" dots; remove the "Your goal" card; add a "By task" card. Page subtitle stays ("n in flow today").

### Copy
`INTROS.flow` (summary, title, body, stops) is rewritten around the new idea: pick a task, focus, then Fern asks if you are done. Stop targets must exist on screen and stay within the tour rules (at most four stops, unique targets, optional where data may be missing). The changelog gets an entry in the next release.

## Animation

Principle: calm, physical, and cheap. Move and fade only (`transform`, `opacity`); the one exception is a row collapsing, done with framer-motion's layout animation so neighbours glide instead of jumping.

- **Start:** the bar enters with a spring (height and opacity, about 380 stiffness and 32 damping, no bounce). The row that started it gets a soft accent highlight that stays while it runs.
- **Progress:** a `scaleX` bar eased linearly over one second per tick, so it flows between ticks and never steps. The clock digits are tabular so they do not jitter.
- **Prompt:** the running bar crossfades into the prompt with a shared-layout transition so it reads as the same object changing, then the three buttons rise in with a short stagger.
- **Yes, check it off:** the checkmark draws (`pathLength`) over about 250 ms, then the row slides out and the list closes up with a layout animation.
- **Tally:** a number ticking up cross-fades, no counting animation.
- **Reduced motion:** wrap in `MotionConfig reducedMotion="user"` (as onboarding does) so movement becomes plain fades or nothing.
- Nothing animates on first paint; use `initial={false}` so reloads are still.

## Tests

- Pure: the rule for when the prompt shows (the five conditions) as a function with a table of cases.
- Server: `taskFocus` counts only finished sessions, only the given user's, sums minutes, and ignores sessions with no task.
- Existing flow tests, intro tests and the `data-tour` targets keep passing.
- Not testable here: the animation itself. It needs a look in a browser at desktop and phone width, with reduced motion on and off.

## Left to the builder

- Exact component structure for the prompt and the shared-layout transition.
- The precise wording of the new intro copy within the tour limits.
- Where the "By task" card sits on the Flow page.

## My calls (the owner can overrule any)

- The prompt window is 30 minutes after the session ended.
- The prompt shows on Today only; elsewhere the existing chime and notification carry it.
- The daily goal is removed from the UI, not from the database.
- "Answered" lives in `localStorage`, not the database.
- The tally counts all-time finished sessions per task, not just this week.
