import "server-only";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { GOOGLE_CALENDAR_SCOPE } from "@/lib/fern/calendar-sync/constants";
import { fromGoogleEvent, toGoogleEvent, type GoogleEvent } from "@/lib/fern/calendar-sync/google-map";
import {
  SyncAuthError,
  SyncEventError,
  SyncRetryError,
  SyncTokenError,
  SyncTokenExpiredError,
  type CalendarAdapter,
  type ExternalEvent,
  type PushEvent,
} from "@/lib/fern/calendar-sync/types";

export const CALENDAR_SCOPE = GOOGLE_CALENDAR_SCOPE;
const BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TIMEOUT_MS = 10_000;
const AUTH_REASONS = ["insufficientPermissions", "authError"];
const RATE_LIMIT_REASONS = ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded"];

const reconnect = "Google Calendar access was lost. Reconnect Google Calendar in Settings.";

/**
 * Maps a failed Google response to Fern's error kinds. Messages never include the request or the token.
 * `write` is true for create, update and delete: there, a refusal that is not about sign-in or limits is about
 * that one event (for example a meeting someone else organizes) and must not stop the rest of the sync.
 */
async function failure(res: Response, write = false): Promise<Error> {
  let reason = "";
  try {
    reason = ((await res.json()) as { error?: { errors?: { reason?: string }[] } }).error?.errors?.[0]?.reason ?? "";
  } catch {
    // no readable body
  }
  if (res.status === 401) return new SyncAuthError(reconnect);
  if (res.status === 403) {
    if (RATE_LIMIT_REASONS.includes(reason)) return new SyncRetryError("Google is limiting requests. Will retry.");
    if (reason === "accessNotConfigured") return new SyncRetryError("The Google Calendar API is not enabled for this Google project.");
    if (write && !AUTH_REASONS.includes(reason)) return new SyncEventError("Google would not let Fern change this event.");
    return new SyncAuthError(reconnect);
  }
  if (res.status === 429 || res.status >= 500) return new SyncRetryError("Google Calendar is not available right now. Will retry.");
  if (write) return new SyncEventError(`Google would not accept the change to this event (HTTP ${res.status}).`);
  return new SyncRetryError(`Google rejected the request (HTTP ${res.status}).`);
}

/** Series count when they started before the window ends; single events when they overlap it. */
/**
 * What a first import keeps: everything not already over. Events past the window's far end are kept too: they move
 * into it as the days pass, and the incremental syncs after this one only report changes, so an event left out now
 * would never arrive unless someone edited it. Only the past is dropped, which the window only moves away from.
 */
function notOver(e: ExternalEvent, w: { from: Date }): boolean {
  if (e.repeat !== "NONE") return true;
  return Date.parse(e.endsAt) > w.from.getTime();
}

/** A Google Calendar client for one person's primary calendar. `timeZone` is theirs, used for repeat end dates. */
export function googleAdapter(accessToken: string, timeZone: string, fetchImpl: typeof fetch = fetch): CalendarAdapter {
  async function call(method: string, url: string, body?: unknown): Promise<Response> {
    try {
      return await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SyncRetryError("Could not reach Google Calendar. Will retry.");
    }
  }
  const ids = async (res: Response) => {
    const g = (await res.json()) as GoogleEvent;
    return { externalId: g.id, etag: g.etag ?? "", updatedAt: g.updated ? new Date(g.updated).toISOString() : new Date().toISOString() };
  };
  const eventUrl = (id: string) => `${BASE}/${encodeURIComponent(id)}?sendUpdates=none`;

  return {
    async list({ syncToken, window }) {
      const upserts: ExternalEvent[] = [];
      const deletedIds: string[] = [];
      let pageToken: string | undefined;
      for (;;) {
        const q = new URLSearchParams({ singleEvents: "false", showDeleted: "true", maxResults: "250" });
        // A first import is not time-limited (Google may then leave out the sync position); past events are dropped below.
        if (syncToken) q.set("syncToken", syncToken);
        if (pageToken) q.set("pageToken", pageToken);
        const res = await call("GET", `${BASE}?${q}`);
        if (res.status === 410) throw new SyncTokenExpiredError("Google asked for a fresh import");
        if (!res.ok) throw await failure(res);
        const page = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string };
        for (const g of page.items ?? []) {
          const c = fromGoogleEvent(g, timeZone);
          if (c.type === "upsert" && (syncToken || notOver(c.event, window))) upserts.push(c.event);
          else if (c.type === "delete") deletedIds.push(c.id);
        }
        if (page.nextPageToken) {
          pageToken = page.nextPageToken;
          continue;
        }
        if (!page.nextSyncToken) throw new SyncRetryError("Google did not return a sync position. Will retry.");
        return { upserts, deletedIds, nextSyncToken: page.nextSyncToken };
      }
    },
    async create(event: PushEvent, externalId?: string) {
      const res = await call("POST", `${BASE}?sendUpdates=none`, { ...toGoogleEvent(event, timeZone), ...(externalId ? { id: externalId } : {}) });
      if (res.status === 409 && externalId) {
        // Already created (a retry, or a push that ran at the same time): bring it up to date instead.
        const patched = await call("PATCH", eventUrl(externalId), toGoogleEvent(event, timeZone));
        if (!patched.ok) throw await failure(patched, true);
        return ids(patched);
      }
      if (!res.ok) throw await failure(res, true);
      return ids(res);
    },
    async update(externalId: string, event: PushEvent, opts?: { fernOriginated?: boolean }) {
      const res = await call("PATCH", eventUrl(externalId), toGoogleEvent(event, timeZone, { patchOfImported: opts?.fernOriginated === false }));
      if (!res.ok) throw await failure(res, true);
      const { etag, updatedAt } = await ids(res);
      return { etag, updatedAt };
    },
    async remove(externalId: string) {
      const res = await call("DELETE", eventUrl(externalId));
      if (res.ok || res.status === 404 || res.status === 410) return; // already gone counts as deleted
      throw await failure(res, true);
    },
  };
}

/**
 * A current Google access token for this person (refreshed when needed by Better Auth).
 * Throws `SyncAuthError` when they must reconnect: no Google account, calendar permission missing, or no refresh token.
 */
export async function getGoogleAccessToken(userId: string): Promise<string> {
  const account = await db.account.findFirst({ where: { userId, providerId: "google" }, select: { id: true, scope: true, refreshToken: true } });
  if (!account) throw new SyncAuthError("Google Calendar is not connected.");
  if (!(account.scope ?? "").split(/[\s,]+/).includes(CALENDAR_SCOPE) || !account.refreshToken) throw new SyncAuthError(reconnect);
  try {
    const { accessToken } = await auth.api.getAccessToken({ body: { accountId: account.id, userId } });
    return accessToken;
  } catch {
    throw new SyncTokenError("Could not get a Google access token. If this keeps happening, reconnect Google Calendar.");
  }
}

/** The adapter to use for this person's sync run. */
export async function googleAdapterFor(userId: string): Promise<CalendarAdapter> {
  const [token, pref] = await Promise.all([getGoogleAccessToken(userId), db.preference.findUnique({ where: { userId }, select: { timeZone: true } })]);
  return googleAdapter(token, pref?.timeZone ?? "UTC");
}
