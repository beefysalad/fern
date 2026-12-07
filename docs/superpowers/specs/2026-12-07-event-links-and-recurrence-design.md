# Event links and recurring events (design)

Status: approach A approved by the user in chat on 2026-12-07. Lands on branch `feat/onboarding-flow` with the onboarding work.

## Intent
Meetings need a one-click way in (an optional link), and many events repeat. Add both to the calendar and the Today schedule.

## Goals
- Optional `url` on an event; only `http`/`https`, max 2000 chars, empty means none. Shown as a "Join" link (opens in a new tab, `rel="noopener noreferrer"`) on the calendar and the Today schedule, separate from the click that edits the event.
- Repeat: Never, Daily, Weekdays (Mon-Fri), Weekly, Monthly, with an optional inclusive "Until" date.
- One stored row per series; occurrences are expanded when loaded, inside the calendar window (180 days back, 365 ahead).
- Occurrences keep their local clock time across daylight-saving changes (computed per day in the user's time zone).

## Non-goals
- No "this event only" edits or deletes: editing or deleting any occurrence changes the whole series.
- No RRULE, custom intervals ("every 2 weeks"), or per-occurrence exceptions.

## Rules
- The series anchor is the stored `startsAt`. Weekdays includes the anchor itself even if it falls on a weekend. Monthly repeats on the anchor's day-of-month and skips months that lack it (31st).
- `repeatUntil` is a calendar date in the user's zone, must not be before the anchor date, and is ignored (stored null) when repeat is Never.
- Editing an occurrence saves against the series anchor date, never the clicked day.
- Blocking time for a task treats expanded occurrences as busy.

## Approaches
A (chosen): one row with `repeat` and `repeatUntil`, expand on read. B: a row per occurrence (many writes, hard bulk edits). C: full RRULE with exceptions (over-scoped).

## Schema
`enum Recurrence { NONE DAILY WEEKDAYS WEEKLY MONTHLY }`; `Event.url String?`, `Event.repeat Recurrence @default(NONE)`, `Event.repeatUntil DateTime? @db.Date`. Existing rows default to NONE with no link.
