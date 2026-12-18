import type { Repeat } from "@/lib/fern/recurrence";

/** The Fern-side fields of an event that are sent to an outside calendar. */
export type PushEvent = {
  title: string;
  startsAt: string; // ISO instant
  endsAt: string; // ISO instant
  url: string | null;
  repeat: Repeat;
  /** Last day of a series as YYYY-MM-DD in the user's zone, inclusive. */
  repeatUntil: string | null;
};

/** An event as read from an outside calendar, already converted to Fern's terms. */
export type ExternalEvent = PushEvent & {
  externalId: string;
  etag: string;
  updatedAt: string; // ISO instant of the provider's last edit
  /** True when Fern cannot represent the event (for example an unusual repeat), so it must not be edited here. */
  readOnly: boolean;
  /** The zone a repeating event follows at the provider; null for single events, or when the provider gave none. */
  timeZone: string | null;
};

export type ListResult = { upserts: ExternalEvent[]; deletedIds: string[]; nextSyncToken: string };
export type PushResult = { externalId: string; etag: string; updatedAt: string };

export interface CalendarAdapter {
  /** Changes since `syncToken`, or, when it is null, everything not over before `window.from` (later events included). */
  list(opts: { syncToken: string | null; window: { from: Date; to: Date } }): Promise<ListResult>;
  /** `externalId` is the id Fern wants the new event to have, so a retry or a concurrent push cannot create it twice. */
  create(event: PushEvent, externalId?: string): Promise<PushResult>;
  /** `fernOriginated` is false for events imported from the provider: only title and time are written, nothing else of theirs is touched. */
  update(externalId: string, event: PushEvent, opts?: { fernOriginated?: boolean }): Promise<Omit<PushResult, "externalId">>;
  remove(externalId: string): Promise<void>;
}

/** The sign-in was revoked or lost its permission: stop syncing until the user reconnects. */
export class SyncAuthError extends Error {}
/** A temporary failure (rate limit, outage, network): try again on the next sync. */
export class SyncRetryError extends Error {}
/** The saved sync position is too old for the provider: start over with a full import. */
export class SyncTokenExpiredError extends Error {}
/** The provider will not accept this one event (for example a meeting someone else organizes). Other events are unaffected. */
export class SyncEventError extends Error {}
/** The sign-in token could not be refreshed. Temporary at first; repeated failures mean it was revoked or expired. */
export class SyncTokenError extends SyncRetryError {}

/** The id Fern gives an event it creates at a provider: its own id as lowercase hex (valid for Google, unique per event). */
export const fernExternalId = (eventId: string): string => eventId.replace(/-/g, "").toLowerCase();

/**
 * True for an event that came from the outside calendar (not one Fern created there). Only its title and times are
 * written back, so its link and repeat belong to the outside calendar and are not changed in Fern.
 */
export const isImportedEvent = (e: { id: string; connectionId: string | null; externalId: string | null }): boolean =>
  e.connectionId !== null && e.externalId !== null && e.externalId !== fernExternalId(e.id);
