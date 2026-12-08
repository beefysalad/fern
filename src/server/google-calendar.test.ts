import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));
const getAccessToken = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: { api: { getAccessToken: (...a: unknown[]) => getAccessToken(...a) } } }));

import { SyncAuthError, SyncEventError, SyncRetryError, SyncTokenError, SyncTokenExpiredError } from "@/lib/fern/calendar-sync/types";
import { CALENDAR_SCOPE, getGoogleAccessToken, googleAdapter } from "./google-calendar";

const TOKEN = "ya29.SECRET-ACCESS-TOKEN";
const WINDOW = { from: new Date("2026-06-01T00:00:00Z"), to: new Date("2027-12-01T00:00:00Z") };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const err = (status: number, reason?: string) => json({ error: { code: status, errors: reason ? [{ reason }] : [] } }, status);

function setup(...responses: (Response | Error)[]) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const queue = [...responses];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error("unexpected extra request");
    if (next instanceof Error) throw next;
    return next;
  });
  return { adapter: googleAdapter(TOKEN, "Asia/Manila", fetchImpl as unknown as typeof fetch), calls };
}
const timed = (id: string, extra: object = {}) => ({
  id,
  etag: `"${id}"`,
  updated: "2026-12-01T00:00:00.000Z",
  summary: id,
  start: { dateTime: "2026-12-07T09:00:00+08:00" },
  end: { dateTime: "2026-12-07T10:00:00+08:00" },
  ...extra,
});

describe("googleAdapter.list", () => {
  it("imports everything on the first pass, with the bearer token and no sync token or time limits", async () => {
    const { adapter, calls } = setup(json({ items: [], nextSyncToken: "S1" }));
    expect(await adapter.list({ syncToken: null, window: WINDOW })).toEqual({ upserts: [], deletedIds: [], nextSyncToken: "S1" });
    const { url, init } = calls[0];
    expect(url.pathname).toBe("/calendar/v3/calendars/primary/events");
    // Google may leave out the sync position when the request is time-limited, so the window is applied here instead.
    expect(url.searchParams.has("timeMin")).toBe(false);
    expect(url.searchParams.has("timeMax")).toBe(false);
    expect(url.searchParams.get("singleEvents")).toBe("false");
    expect(url.searchParams.get("showDeleted")).toBe("true");
    expect(url.searchParams.has("syncToken")).toBe(false);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("drops only past events on a first import (later ones move into the window over time), but keeps every change on an incremental one", async () => {
    const old = timed("old", { start: { dateTime: "2025-01-07T09:00:00+08:00" }, end: { dateTime: "2025-01-07T10:00:00+08:00" } });
    const series = timed("series", { start: { dateTime: "2024-01-01T09:00:00+08:00" }, end: { dateTime: "2024-01-01T10:00:00+08:00" }, recurrence: ["RRULE:FREQ=WEEKLY"] });
    const future = timed("future", { start: { dateTime: "2031-01-07T09:00:00+08:00" }, end: { dateTime: "2031-01-07T10:00:00+08:00" } });
    const items = [timed("inside"), old, series, future];
    const first = setup(json({ items, nextSyncToken: "S" }));
    expect((await first.adapter.list({ syncToken: null, window: WINDOW })).upserts.map((e) => e.externalId)).toEqual(["inside", "series", "future"]);
    const later = setup(json({ items, nextSyncToken: "S" }));
    expect((await later.adapter.list({ syncToken: "S0", window: WINDOW })).upserts).toHaveLength(4);
  });

  it("sends only the sync token on an incremental pull", async () => {
    const { adapter, calls } = setup(json({ items: [], nextSyncToken: "S2" }));
    await adapter.list({ syncToken: "S1", window: WINDOW });
    expect(calls[0].url.searchParams.get("syncToken")).toBe("S1");
    expect(calls[0].url.searchParams.has("timeMin")).toBe(false);
    expect(calls[0].url.searchParams.has("timeMax")).toBe(false);
  });

  it("follows pages and takes the sync token from the last one", async () => {
    const { adapter, calls } = setup(json({ items: [timed("a")], nextPageToken: "P2" }), json({ items: [timed("b")], nextSyncToken: "S9" }));
    const r = await adapter.list({ syncToken: null, window: WINDOW });
    expect(r.upserts.map((e) => e.externalId)).toEqual(["a", "b"]);
    expect(r.nextSyncToken).toBe("S9");
    expect(calls[1].url.searchParams.get("pageToken")).toBe("P2");
  });

  it("converts events, drops all-day ones and reports cancelled ones as deletions", async () => {
    const { adapter } = setup(json({ items: [timed("a"), { id: "allday", start: { date: "2026-12-07" }, end: { date: "2026-12-08" } }, { id: "gone", status: "cancelled" }], nextSyncToken: "S" }));
    const r = await adapter.list({ syncToken: "S0", window: WINDOW });
    expect(r.upserts.map((e) => e.externalId)).toEqual(["a"]);
    expect(r.deletedIds).toEqual(["gone"]);
  });

  it("signals an expired sync token", async () => {
    const { adapter } = setup(err(410, "fullSyncRequired"));
    await expect(adapter.list({ syncToken: "OLD", window: WINDOW })).rejects.toBeInstanceOf(SyncTokenExpiredError);
  });
});

describe("googleAdapter errors", () => {
  it.each([
    ["401", err(401), SyncAuthError],
    ["403 insufficient permissions", err(403, "insufficientPermissions"), SyncAuthError],
    ["403 rate limit", err(403, "rateLimitExceeded"), SyncRetryError],
    ["403 API not enabled", err(403, "accessNotConfigured"), SyncRetryError],
    ["429", err(429), SyncRetryError],
    ["503", err(503), SyncRetryError],
    ["400", err(400), SyncRetryError],
  ])("maps %s", async (_n, response, kind) => {
    const { adapter } = setup(response);
    await expect(adapter.list({ syncToken: null, window: WINDOW })).rejects.toBeInstanceOf(kind);
  });

  it("treats a network failure as temporary", async () => {
    const { adapter } = setup(new TypeError("fetch failed"));
    await expect(adapter.list({ syncToken: null, window: WINDOW })).rejects.toBeInstanceOf(SyncRetryError);
  });

  it("never puts the access token in an error message", async () => {
    for (const response of [err(401), err(500), new TypeError(`fetch failed for Bearer ${TOKEN}`)]) {
      const { adapter } = setup(response);
      const e = await adapter.list({ syncToken: null, window: WINDOW }).catch((x: Error) => x);
      expect((e as Error).message).not.toContain(TOKEN);
    }
  });
});

describe("googleAdapter writes", () => {
  const push = { title: "Standup", startsAt: "2026-12-07T01:00:00.000Z", endsAt: "2026-12-07T01:30:00.000Z", url: null, repeat: "WEEKLY" as const, repeatUntil: null };

  it("creates an event without emailing anyone, and returns its ids", async () => {
    const { adapter, calls } = setup(json({ id: "new1", etag: '"e1"', updated: "2026-12-07T00:00:00.000Z" }));
    expect(await adapter.create(push)).toEqual({ externalId: "new1", etag: '"e1"', updatedAt: "2026-12-07T00:00:00.000Z" });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url.searchParams.get("sendUpdates")).toBe("none");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ summary: "Standup", start: { dateTime: "2026-12-07T09:00:00", timeZone: "Asia/Manila" }, recurrence: ["RRULE:FREQ=WEEKLY"] });
  });

  it("patches an event by its encoded id", async () => {
    const { adapter, calls } = setup(json({ id: "a/b", etag: '"e2"', updated: "2026-12-07T00:00:00.000Z" }));
    expect(await adapter.update("a/b", push)).toEqual({ etag: '"e2"', updatedAt: "2026-12-07T00:00:00.000Z" });
    expect(calls[0].init.method).toBe("PATCH");
    expect(calls[0].url.pathname).toBe("/calendar/v3/calendars/primary/events/a%2Fb");
  });

  it("deletes an event, and counts one that is already gone as deleted", async () => {
    for (const response of [new Response(null, { status: 204 }), err(404), err(410)]) {
      const { adapter, calls } = setup(response);
      await expect(adapter.remove("x")).resolves.toBeUndefined();
      expect(calls[0].init.method).toBe("DELETE");
    }
  });

  it("blames the event, not the connection, when Google refuses one write", async () => {
    for (const response of [err(403, "forbiddenForNonOrganizer"), err(404), err(400)]) {
      const { adapter } = setup(response);
      await expect(adapter.update("x", push)).rejects.toBeInstanceOf(SyncEventError);
    }
    const { adapter } = setup(err(400));
    await expect(adapter.create(push, "abc")).rejects.toBeInstanceOf(SyncEventError);
  });

  it("still asks for a reconnect or a retry when a write fails for those reasons", async () => {
    await expect(setup(err(401)).adapter.update("x", push)).rejects.toBeInstanceOf(SyncAuthError);
    await expect(setup(err(403, "insufficientPermissions")).adapter.update("x", push)).rejects.toBeInstanceOf(SyncAuthError);
    await expect(setup(err(429)).adapter.update("x", push)).rejects.toBeInstanceOf(SyncRetryError);
    await expect(setup(err(503)).adapter.create(push)).rejects.toBeInstanceOf(SyncRetryError);
  });

  it("creates with the id Fern chose, and updates instead when Google says it already exists", async () => {
    const { adapter, calls } = setup(err(409), json({ id: "abc123", etag: '"e3"', updated: "2026-12-07T00:00:00.000Z" }));
    expect(await adapter.create(push, "abc123")).toEqual({ externalId: "abc123", etag: '"e3"', updatedAt: "2026-12-07T00:00:00.000Z" });
    expect(JSON.parse(String(calls[0].init.body)).id).toBe("abc123");
    expect(calls[1].init.method).toBe("PATCH");
    expect(calls[1].url.pathname).toBe("/calendar/v3/calendars/primary/events/abc123");
  });

  it("patches an event that came from Google with only its title and time", async () => {
    const { adapter, calls } = setup(json({ id: "g1", etag: '"e4"', updated: "2026-12-07T00:00:00.000Z" }));
    await adapter.update("g1", { ...push, url: "https://zoom.us/j/1" }, { fernOriginated: false });
    const body = JSON.parse(String(calls[0].init.body));
    expect(Object.keys(body).sort()).toEqual(["end", "start", "summary"]);
    expect(body.start).not.toHaveProperty("timeZone");
  });
});

describe("getGoogleAccessToken", () => {
  beforeEach(async () => {
    await resetDb();
    getAccessToken.mockReset();
  });
  afterAll(() => testDb.$disconnect());

  const link = async (scope: string | null, refreshToken: string | null = "r") => {
    const { id } = await makeUser();
    const a = await testDb.account.create({ data: { id: "acc-" + id, accountId: "g-" + id, providerId: "google", userId: id, scope, refreshToken } });
    return { userId: id, accountRowId: a.id };
  };

  it("returns a fresh token for the user's Google account", async () => {
    const { userId, accountRowId } = await link(`openid email ${CALENDAR_SCOPE}`);
    getAccessToken.mockResolvedValue({ accessToken: "tok", scopes: ["openid", CALENDAR_SCOPE] });
    expect(await getGoogleAccessToken(userId)).toBe("tok");
    expect(getAccessToken).toHaveBeenCalledWith({ body: { accountId: accountRowId, userId } });
  });

  it("needs a reconnect when there is no Google account, no calendar permission or no refresh token", async () => {
    const { id } = await makeUser();
    await expect(getGoogleAccessToken(id)).rejects.toBeInstanceOf(SyncAuthError);
    const noScope = await link("openid email");
    await expect(getGoogleAccessToken(noScope.userId)).rejects.toBeInstanceOf(SyncAuthError);
    const noRefresh = await link(`openid ${CALENDAR_SCOPE}`, null);
    await expect(getGoogleAccessToken(noRefresh.userId)).rejects.toBeInstanceOf(SyncAuthError);
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it("treats a failed refresh as temporary and keeps the secret out of the message", async () => {
    const { userId } = await link(CALENDAR_SCOPE);
    getAccessToken.mockRejectedValue(new Error(`refresh failed for ${TOKEN}`));
    const e = await getGoogleAccessToken(userId).catch((x: Error) => x);
    expect(e).toBeInstanceOf(SyncTokenError);
    expect(e).toBeInstanceOf(SyncRetryError);
    expect((e as Error).message).not.toContain(TOKEN);
  });

  it("only looks at the asked user's account", async () => {
    const a = await link(CALENDAR_SCOPE);
    const b = await link(CALENDAR_SCOPE);
    getAccessToken.mockResolvedValue({ accessToken: "tok", scopes: [CALENDAR_SCOPE] });
    await getGoogleAccessToken(b.userId);
    expect(getAccessToken).toHaveBeenCalledWith({ body: { accountId: b.accountRowId, userId: b.userId } });
    expect(a.accountRowId).not.toBe(b.accountRowId);
  });
});
