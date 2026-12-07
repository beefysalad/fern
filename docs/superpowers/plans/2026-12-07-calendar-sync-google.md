# Calendar Sync (Google first) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two-way sync of a user's primary Google Calendar with Fern events, built on a provider-neutral engine so Outlook can be added later as one adapter.

**Architecture:** A pure mapping module converts Google events to and from Fern fields. A sync engine talks to a `CalendarAdapter` interface (a fake in tests, a fetch-based Google client in production), stores each link in `CalendarConnection` plus `Event.externalId`, pulls incremental changes with Google's `syncToken`, and pushes Fern edits after the Fern save succeeds. Tokens stay in Better Auth's `account` table and are read server-side only.

**Tech Stack:** Next.js 16 server actions, Prisma 7 + Postgres, Better Auth 1.7.18 (`linkSocial`, `getAccessToken`), Zod 4, Vitest. No Google SDK; plain `fetch`.

**Spec:** `docs/superpowers/specs/2026-12-07-calendar-sync-design.md` (approved by the owner in chat, including: existing Fern events are not pushed; all-day events and single-occurrence exceptions are skipped in v1).

## Global Constraints
- Read `node_modules/next/dist/docs/` before touching routing or server actions (AGENTS.md). Better Auth is 1.7.18: check `node_modules/better-auth` types for `linkSocial` scopes/offline access and `getAccessToken` before using them.
- Google scope is exactly `https://www.googleapis.com/auth/calendar.events`; primary calendar id is `primary`. Sync window is 180 days back to 365 ahead (use `calendarWindow` from `src/server/event-view.ts`).
- Tokens never reach the client; the client only sees `{ provider, status, lastSyncedAt, lastError }`.
- Never delete or change anything on Google because of a disconnect or a sync error. Never create duplicates.
- Commits carry no attribution trailer (repo hook). Prisma stays on 7.10.1. Real-Google checks need the owner's credentials; until then every test uses the fake adapter or mocked `fetch`.

## Review Focus
- Running a sync twice, or two syncs at once, creates no duplicate events.
- A change Fern just pushed does not come back and rewrite the Fern event (echo loop); conflicts resolve to the later edit.
- Google `410 Gone` on a stale `syncToken` triggers a full re-import, not a stuck connection.
- A revoked token or removed permission marks the connection `NEEDS_RECONNECT` and stops syncing; it does not throw into page load.
- A read-only imported series (unsupported repeat) cannot be edited or deleted from Fern, in the UI and in the server.
- Disconnect keeps all events in Fern as plain events and sends nothing to Google.
- All-day events, cancelled events and series exceptions are skipped without errors; times convert correctly across time zones and daylight saving.

---

### Task 1: Schema and migration
**Files:** `prisma/schema.prisma`, new migration, `src/server/constraints.test.ts` (extend).
**Produces:** `enum CalendarProvider { GOOGLE OUTLOOK }`, `enum ConnectionStatus { ACTIVE NEEDS_RECONNECT }`, `model CalendarConnection { id, userId (cascade), provider, calendarId String @default("primary"), syncToken String?, lastSyncedAt DateTime? @db.Timestamptz(3), lastError String?, status ConnectionStatus @default(ACTIVE), connectedAt DateTime @default(now()) @db.Timestamptz(3), @@unique([userId, provider]) }`; `Event` gains `connectionId String?` (relation, `onDelete: SetNull`), `externalId String?`, `externalEtag String?`, `externalUpdatedAt DateTime? @db.Timestamptz(3)`, `readOnly Boolean @default(false)`, `@@unique([connectionId, externalId])`.
- [ ] Write failing constraint tests: a second connection for the same user and provider is rejected; two events with the same `(connectionId, externalId)` are rejected; deleting a connection leaves its events with `connectionId` null; deleting a user removes connections.
- [ ] Add the schema, run `npx prisma migrate dev --name calendar_sync`, then apply to the test DB (`.env.test` + `migrate deploy`), `prisma generate`. Tests green; commit.

### Task 2: Provider interface and Google mapping (pure)
**Files:** `src/lib/fern/calendar-sync/types.ts`, `src/lib/fern/calendar-sync/google-map.ts` (+ `.test.ts`), `src/lib/fern/calendar-sync/fake-adapter.ts`.
**Produces:**
- `type ExternalEvent = { externalId; etag; updatedAt: string; title; startsAt: string; endsAt: string; url: string | null; repeat: Repeat; repeatUntil: string | null; readOnly: boolean }`.
- `interface CalendarAdapter { list(opts: { syncToken: string | null; window: { from: Date; to: Date } }): Promise<{ upserts: ExternalEvent[]; deletedIds: string[]; nextSyncToken: string }>; create(e: PushEvent): Promise<{ externalId; etag; updatedAt }>; update(externalId, e: PushEvent): Promise<{ etag; updatedAt }>; remove(externalId): Promise<void> }` and `class SyncAuthError extends Error` (token revoked) vs `SyncRetryError` (try later).
- `fromGoogleEvent(g, timeZone): ExternalEvent | "skip"`; `toGoogleEvent(e: PushEvent, timeZone): object`; `PushEvent` = Fern fields (title, startsAt, endsAt, url, repeat, repeatUntil).
- [ ] Failing tests, one per behaviour: timed event converts to instants; all-day (`start.date`), `status: "cancelled"` and exception instances (`recurringEventId`) return `"skip"` (cancelled instead reports as a deletion); meeting link taken from `hangoutLink`, else a video entry in `conferenceData`, else an http(s) URL in `location`/`description`, else null; RRULE `FREQ=DAILY|WEEKLY|MONTHLY` and `BYDAY=MO,TU,WE,TH,FR` map to `DAILY|WEEKLY|MONTHLY|WEEKDAYS` with `UNTIL` as `repeatUntil`; any other RRULE (INTERVAL>1, COUNT, other BYDAY, BYMONTHDAY mismatch) gives `repeat` NONE-with-`readOnly: true` and the original rule untouched on Google; round trip `toGoogleEvent` then `fromGoogleEvent` is stable; weekly in `America/New_York` across a DST change keeps its local time.
- [ ] Implement, keeping the fake adapter an in-memory store with `list` honouring `syncToken` and counting calls. Green; commit.

### Task 3: Sync engine
**Files:** `src/server/calendar-sync.ts` (+ `.test.ts`, against the test DB with the fake adapter), small hook calls in `src/server/events.ts`.
**Consumes:** Task 1 models, Task 2 types, `saveEvent`/`deleteEvent`/`listEvents`.
**Produces:** `pullChanges(userId: string, adapter: CalendarAdapter, now?: Date): Promise<{ created; updated; deleted }>`; `pushSaved(userId, eventId, adapter)`; `pushDeleted(userId, externalId, adapter)`; `connectGoogle`/`disconnect(userId, provider)` DB helpers; `SyncStatus`.
- [ ] Failing tests for every Review Focus line that is engine-side: first pull imports the window and stores `syncToken`; second pull with no changes writes nothing; repeated or concurrent pulls (use a per-connection advisory lock, `pg_try_advisory_xact_lock`) leave one row per `externalId`; an edit pushed from Fern stores the returned etag so the next pull ignores it; a provider change newer than `updatedAt` overwrites the Fern event, an older one does not; provider deletion deletes the Fern event; a stale-token `410` resets `syncToken` and does a full import; `SyncAuthError` sets `NEEDS_RECONNECT` and `lastError`, `SyncRetryError` only records `lastError`; `readOnly` events are rejected by `saveEvent`/`deleteEvent` with a clear error; events existing before connecting are never pushed; events created in Fern after connecting get an `externalId` after push, and a failed push leaves the Fern event saved and unlinked until the next sync; `disconnect` keeps events, clears `connectionId`/`externalId`, and calls the adapter nothing.
- [ ] Implement; wire `saveEvent`/`deleteEvent` callers (the actions) to call the push after a successful save, never before. Green; commit.

### Task 4: Google adapter and auth scope
**Files:** `src/server/google-calendar.ts` (+ `.test.ts` with mocked `fetch`), `src/lib/auth.ts`, `.env.example`.
**Produces:** `googleAdapter(accessToken: string, timeZone: string): CalendarAdapter` and `getGoogleAccessToken(userId): Promise<string>` using `auth.api.getAccessToken` (refreshes automatically); maps HTTP `401/403 (invalid_grant, insufficient scope)` to `SyncAuthError`, `410` to a full-resync signal, `429/5xx/network` to `SyncRetryError`; pages through `nextPageToken`; uses `singleEvents=false`, `showDeleted=true`, a 10 s timeout per call.
- [ ] Failing tests with mocked `fetch`: request URLs/params (`timeMin`, `timeMax`, `syncToken`, `pageToken`), pagination merged, `410` handled, auth/retry error mapping, create/update/remove payloads, and that the `Authorization` header never appears in thrown messages.
- [ ] Configure Google to request offline access and the calendar scope on connect, without changing the sign-in scopes (verify the exact `linkSocial` option against Better Auth 1.7.18 types; if scopes cannot be passed per call, add `accessType: "offline"` to the provider and request the calendar scope only from the connect button). Document in `.env.example`. Green; commit.

### Task 5: Actions, Settings UI and refresh trigger
**Files:** `src/app/actions/calendar-sync.ts`, `src/components/fern/app/settings.tsx`, new `src/components/fern/calendar-sync.tsx`, `src/components/fern/events-sync.tsx`, `src/app/fern.css`.
**Produces:** server actions `syncNowAction(): Promise<SyncStatus>`, `disconnectCalendarAction(provider)`, `getCalendarStatusAction()`; a "Calendars" section in Settings with Connect Google (`authClient.linkSocial`), status line (last synced, last error, "Needs reconnecting" with a Reconnect button), Sync now, Disconnect; a client timer that calls `syncNowAction` on mount and every 5 minutes while visible, then refreshes the loaded events when anything changed. Imported read-only events show a "Managed in Google" note in the event dialog with Save and Delete disabled; imported events show their meeting link through the existing link button.
- [ ] Failing tests for action auth (unauthenticated rejected; user A cannot sync or disconnect user B) and for the status shape; then build the UI. `tsc`, `eslint`, full `vitest`, `npm run build` clean; commit.
- [ ] With the owner's Google keys in `.env`, check in the browser: connect, import, create an event in Fern and see it in Google, edit it in Google and see it in Fern, disconnect. Record the result; if the keys are not there yet, say so plainly instead.
