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
};

export type ListResult = { upserts: ExternalEvent[]; deletedIds: string[]; nextSyncToken: string };
export type PushResult = { externalId: string; etag: string; updatedAt: string };

export interface CalendarAdapter {
  /** Changes since `syncToken`, or everything inside `window` when it is null. */
  list(opts: { syncToken: string | null; window: { from: Date; to: Date } }): Promise<ListResult>;
  create(event: PushEvent): Promise<PushResult>;
  update(externalId: string, event: PushEvent): Promise<Omit<PushResult, "externalId">>;
  remove(externalId: string): Promise<void>;
}

/** The sign-in was revoked or lost its permission: stop syncing until the user reconnects. */
export class SyncAuthError extends Error {}
/** A temporary failure (rate limit, outage, network): try again on the next sync. */
export class SyncRetryError extends Error {}
/** The saved sync position is too old for the provider: start over with a full import. */
export class SyncTokenExpiredError extends Error {}
