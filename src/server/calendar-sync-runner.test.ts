import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));
const googleAdapterFor = vi.fn();
vi.mock("./google-calendar", async (orig) => ({ ...(await orig<typeof import("./google-calendar")>()), googleAdapterFor: (...a: unknown[]) => googleAdapterFor(...a) }));
vi.mock("@/lib/auth", () => ({ auth: { api: {} } }));

import { FakeCalendar } from "@/lib/fern/calendar-sync/fake-adapter";
import { SyncAuthError, SyncTokenError } from "@/lib/fern/calendar-sync/types";
import { afterEventDeleted, afterEventSaved, calendarStatus, connectGoogle, disconnectGoogle, syncNow } from "./calendar-sync-runner";
import { connectCalendar, linkOf } from "./calendar-sync";
import { CALENDAR_SCOPE } from "./google-calendar";
import { deleteEvent, saveEvent } from "./events";
import { provisionUser } from "./provision";

const oldClock = () => new Date("2026-12-01T00:00:00.000Z");
const base = { title: "Mine", startsAt: new Date("2026-12-08T09:00:00Z"), endsAt: new Date("2026-12-08T10:00:00Z"), kind: "MEETING" as const };

async function person(withScope = true) {
  const { id } = await makeUser();
  await provisionUser(id);
  await testDb.account.create({ data: { id: "acc-" + id, accountId: "g-" + id, providerId: "google", userId: id, scope: withScope ? `openid ${CALENDAR_SCOPE}` : "openid email", refreshToken: "r" } });
  return id;
}

describe("calendar sync runner", () => {
  beforeEach(async () => {
    await resetDb();
    googleAdapterFor.mockReset();
  });
  afterAll(() => testDb.$disconnect());

  it("reports not connected, then connected, in the shape the client sees", async () => {
    const u = await person();
    expect(await calendarStatus(u)).toEqual([{ provider: "GOOGLE", status: "NOT_CONNECTED", lastSyncedAt: null, lastError: null }]);
    await connectCalendar(u, "GOOGLE");
    expect((await calendarStatus(u))[0]).toMatchObject({ provider: "GOOGLE", status: "ACTIVE", lastSyncedAt: null, lastError: null });
    expect(Object.keys((await calendarStatus(u))[0]).sort()).toEqual(["lastError", "lastSyncedAt", "provider", "status"]); // no tokens, ids or sync positions
  });

  it("does nothing, and builds no adapter, for someone who has not connected", async () => {
    const u = await person();
    expect(await syncNow(u)).toMatchObject({ changed: false });
    expect(googleAdapterFor).not.toHaveBeenCalled();
  });

  it("imports on connect and reports changes only when something changed", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", title: "From Google" });
    googleAdapterFor.mockResolvedValue(cal);
    expect(await connectGoogle(u)).toMatchObject({ changed: true });
    expect((await testDb.event.findMany({ where: { userId: u } })).map((e) => e.title)).toEqual(["From Google"]);
    expect(await syncNow(u)).toMatchObject({ changed: false });
    cal.put({ externalId: "a", title: "Edited" }, "2999-01-01T00:00:00.000Z");
    expect(await syncNow(u)).toMatchObject({ changed: true });
  });

  it("refuses to connect when Google did not grant calendar access", async () => {
    const u = await person(false);
    await expect(connectGoogle(u)).rejects.toThrow(/permission/i);
    expect(await testDb.calendarConnection.count()).toBe(0);
    const { id } = await makeUser();
    await expect(connectGoogle(id)).rejects.toThrow(/permission/i); // no Google account at all
  });

  it("flips to needs-reconnect, without throwing, when the token cannot be used", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    googleAdapterFor.mockRejectedValue(new SyncAuthError("Reconnect Google Calendar in Settings."));
    await expect(syncNow(u)).resolves.toMatchObject({ changed: false });
    expect((await calendarStatus(u))[0]).toMatchObject({ status: "NEEDS_RECONNECT", lastError: "Reconnect Google Calendar in Settings." });
  });

  it("sends a saved event and a deletion to Google, and swallows failures", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    googleAdapterFor.mockResolvedValue(cal);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await afterEventSaved(u, e.id);
    expect(cal.size).toBe(1);
    const link = await linkOf(u, e.id);
    await deleteEvent(u, e.id);
    await afterEventDeleted(u, link);
    expect(cal.size).toBe(0);
    googleAdapterFor.mockRejectedValue(new Error("boom Bearer SECRET"));
    const e2 = await saveEvent(u, base);
    await expect(afterEventSaved(u, e2.id)).resolves.toBeUndefined();
    await expect(afterEventDeleted(u, { provider: "GOOGLE", externalId: "x" })).resolves.toBeUndefined();
  });

  it("a new event whose push could not even start (token failure) is still created by the next sync", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    googleAdapterFor.mockResolvedValue(cal);
    await connectGoogle(u);
    const ev = await saveEvent(u, base);
    googleAdapterFor.mockRejectedValueOnce(new SyncTokenError("no token"));
    await afterEventSaved(u, ev.id);
    expect(cal.calls.create).toBe(0);
    const r = await syncNow(u);
    expect(r.status[0]).toMatchObject({ status: "ACTIVE", lastError: null });
    expect(cal.calls.create).toBe(1);
    expect(cal.size).toBe(1);
  });

  it("events made before connecting stay in Fern only", async () => {
    const u = await person();
    await saveEvent(u, base);
    const cal = new FakeCalendar(oldClock);
    googleAdapterFor.mockResolvedValue(cal);
    await connectGoogle(u);
    await syncNow(u);
    expect(cal.calls.create).toBe(0);
  });

  it("does nothing after a save for someone who has not connected", async () => {
    const u = await person();
    const e = await saveEvent(u, base);
    await afterEventSaved(u, e.id);
    await afterEventDeleted(u, null);
    expect(googleAdapterFor).not.toHaveBeenCalled();
  });

  it("disconnects only the asked user", async () => {
    const a = await person();
    const b = await person();
    await connectCalendar(a, "GOOGLE");
    await connectCalendar(b, "GOOGLE");
    await disconnectGoogle(a);
    expect((await calendarStatus(a))[0].status).toBe("NOT_CONNECTED");
    expect((await calendarStatus(b))[0].status).toBe("ACTIVE");
  });
});
