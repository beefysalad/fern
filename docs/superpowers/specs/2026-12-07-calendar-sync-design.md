# Calendar sync with Google and Outlook (design)

Status: draft for the owner's approval. Nothing is built until approved.
Decisions the owner already made in chat: two-way sync, primary calendar only, Google and Outlook (not Apple), Google first. Everything else below is a proposal and marked as my call.

## Intent
Fern's calendar should hold the events people already have in Google Calendar or Outlook, and events made in Fern should show up there too, so there is one place to look.

## Goals
- Connect a Google or Outlook account from Settings, and disconnect it.
- Two-way sync of the account's primary calendar: create, edit and delete flow both ways.
- Meeting links (Google Meet, Teams, Zoom) arrive as the event's link.
- A failed sync never loses a Fern event or blocks saving it.
- One shared sync layer; each provider is a small adapter.

## Non-goals
- Apple Calendar (no OAuth or API; a read-only `.ics` feed or CalDAV could come later).
- Several calendars per account, shared calendars, invitations, attendees, reminders, colours.
- Real-time push (webhooks need a public URL). Sync polls instead.
- Repeats beyond Fern's own options (never, daily, weekdays, weekly, monthly, optional until).

## Anti-goals
- Never delete anything on the provider side because of a disconnect or a sync error.
- Never create duplicates when a sync runs twice or runs at the same time as an edit.
- Never keep tokens anywhere readable by the browser.

## Behaviour
**Connecting.** Settings gets an "Calendars" section with Connect Google and Connect Outlook. Connect asks the provider for calendar permission through Better Auth (Google: `calendar.events` scope plus offline access; Microsoft: `Calendars.ReadWrite` and `offline_access`). Tokens stay in the existing `account` table. A user can connect each provider once. The first sync imports the window the calendar already loads (about 180 days back, 365 ahead). Existing Fern events are **not** pushed; only events created or edited in Fern after connecting go out (my call; avoids flooding someone's real calendar).

**Provider to Fern.** On page load and then at most every 5 minutes while the app is open, plus a "Sync now" button, Fern asks the provider for changes since the last sync (Google `syncToken`, Microsoft Graph delta). Each changed event is matched by its provider id: new ones are created, changed ones updated, cancelled ones deleted from Fern.

**Fern to provider.** Saving or deleting an event that is linked to a provider (or was made after connecting) queues a push. The save in Fern succeeds first; the push runs right after, and a failed push is retried on the next sync.

**Conflicts.** The most recent edit wins, compared by the provider's `updated` time against Fern's `updatedAt`. A change Fern just pushed is recognised by its stored provider version, so it does not bounce back.

**Repeats.** Google and Outlook series map onto Fern's repeat options when they match exactly (daily, every weekday, weekly on the start's weekday, monthly on the start's day, optional end date). Anything else (every 2 weeks, last Friday, several weekdays) is imported as a **read-only** series, marked "Managed in Google" or "Managed in Outlook", and edited only on the provider. Single changed occurrences of a series (exceptions) are ignored in v1 and noted in the sync status (my call).

**Imported events.** Kind is Meeting when there is a meeting link or attendees, otherwise Personal. All-day events are skipped in v1 (Fern has no all-day concept). Time zones are converted to instants; Fern shows them in the user's own zone as it does today.

**Disconnect.** Removes the stored link between accounts (tokens and sync state for that provider). Events already in Fern stay, now plain Fern events. Nothing is changed or deleted on the provider.

**Errors.** Settings shows last synced time and the last error per provider. If the provider says the token is revoked or the permission was removed, the connection is marked "Needs reconnecting" and sync stops until the user reconnects.

## Constraints
- Next.js 16 server actions only; no new public routes except the OAuth callback Better Auth already owns.
- Tokens never leave the server; the client only sees connected/not connected, last synced, last error.
- Provider calls go through one small client per provider with a timeout and an error type that separates "retry later" from "reconnect".
- Google OAuth app in Testing mode limits the app to listed test users and expires refresh tokens after 7 days until the app is published and verified; that is the owner's to set up. The Azure registration is free; it must allow personal and work accounts.

## Approaches
A (recommended): a provider adapter interface plus one shared sync engine; incremental sync with Google `syncToken` and Graph delta; polling. B: nightly full re-import (simple, but edits take hours and deletions are guesswork). C: webhooks first (fast, but needs a public HTTPS URL and renewal jobs; later). A is chosen because it is the least code that is still correct, and Outlook costs little once Google exists.

## Data model (proposal)
- `CalendarConnection { id, userId, provider GOOGLE|OUTLOOK, accountId (→ account), calendarId, syncToken?, lastSyncedAt?, lastError?, status ACTIVE|NEEDS_RECONNECT, createdAt }`, unique on (userId, provider).
- `Event` gains `connectionId?`, `externalId?`, `externalEtag?`, `externalUpdatedAt?`, `readOnly Boolean @default(false)`; unique on (connectionId, externalId).

## Left to the builder
Adapter method names, retry timings, how sync is triggered (client timer calling a server action is fine), and test doubles for the providers. Tests run against fake adapters; real-provider checks need the owner's credentials.

## Open questions
1. Should events created before connecting also be pushed (default: no)?
2. OK to skip all-day events and series exceptions in v1 (default: yes)?
