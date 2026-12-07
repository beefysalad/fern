# Event Links and Recurrence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** Optional clickable links and recurrence on calendar events, shown on the calendar and Today page.
**Architecture:** Pure `src/lib/fern/recurrence.ts` expands a series into occurrences in the user's time zone; `listEvents` returns series; `toClientEvents` expands for the UI; the client store reuses it after saves.
**Tech Stack:** Next.js 16, Prisma 7, Zod, Vitest.
**Spec:** `docs/superpowers/specs/2026-12-07-event-links-and-recurrence-design.md`

## Global Constraints
- Read `node_modules/next/dist/docs/` before touching routing or server actions (AGENTS.md).
- URLs: only `http:`/`https:`; never render a stored URL without that check. Link anchors use `target="_blank" rel="noopener noreferrer"`.
- No attribution trailer in commits (repo hook). Prisma stays on 7.10.1.

## Review Focus
- Weekly/monthly series across a DST change keep the same local time.
- Monthly on the 31st skips short months; Weekdays anchored on a Saturday includes the anchor.
- `repeatUntil` inclusive; before-anchor `until` rejected; `until` with Never is dropped.
- `javascript:`, `data:`, over-long and whitespace-only URLs rejected / treated as empty.
- Editing a later occurrence never moves the series anchor.
- Block-time avoids recurring occurrences; deleting removes every occurrence from the UI.

### Task 1: Recurrence module, schema, server
Files: `prisma/schema.prisma`, new migration, `src/lib/fern/recurrence.ts`(+test), `src/lib/fern/event-link.ts`(+test), `src/server/events.ts`(+test), `src/server/event-view.ts`(+test), `src/lib/fern/types.ts`.
Interfaces: `type Repeat = "NONE"|"DAILY"|"WEEKDAYS"|"WEEKLY"|"MONTHLY"`; `expandOccurrences(s:{startsAt:string;endsAt:string;repeat:Repeat;repeatUntil:string|null}, range:{from:Date;to:Date}, tz:string): {startsAt:string;endsAt:string}[]`; `parseEventUrl(raw: string|null|undefined): string|null` (throws on invalid); `ServerEvent` gains `url:string|null; repeat:Repeat; repeatUntil:string|null`; `EventInput` gains `url?; repeat?; repeatUntil?: string|null`; `CalEvent` gains `url?: string; repeat: "none"|"daily"|"weekdays"|"weekly"|"monthly"; until?: string; anchor: number`.
- [ ] Failing tests for each Review Focus line, then implement; migration applied to dev and test DBs; `npx vitest run` green; commit.

### Task 2: Action, store, dialog, calendar, Today
Files: `src/app/actions/events.ts`, `src/components/fern/store.tsx`, `src/components/fern/overlays.tsx`, `src/components/fern/app/calendar.tsx`, `src/components/fern/app/today.tsx`, `src/components/fern/icon.tsx` (add `link`, `repeat`), `src/app/fern.css`, `src/lib/fern/types.ts` (`EventDraft`).
- [ ] Zod schema accepts `url`, `repeat`, `repeatUntil` (YYYY-MM-DD). Dialog gets Link, Repeat and Until fields. Calendar and Today render a Join link plus a repeat marker. Store saves against `anchor`, re-expands the series after a save, and removes every occurrence on delete. tsc, eslint, tests green; commit.

### Task 3: Check in the browser
- [ ] Create a weekly event with a link, see it on later weeks and on Today, click Join, edit a later occurrence, delete the series; remove test data; `npm run build`.
