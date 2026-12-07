import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { FakeCalendar } from "@/lib/fern/calendar-sync/fake-adapter";
import { SyncAuthError, SyncRetryError } from "@/lib/fern/calendar-sync/types";
import { connectCalendar, disconnectCalendar, linkOf, pullChanges, pushDeleted, pushSaved } from "./calendar-sync";
import { deleteEvent, saveEvent } from "./events";
import { provisionUser } from "./provision";

const OLD = "2026-12-01T00:00:00.000Z"; // remote edits made long before "now" in these tests
const oldClock = () => new Date(OLD);
const at = (s: string) => new Date(s);
const FAR_FUTURE = "2999-01-01T00:00:00.000Z";

async function person() {
  const { id } = await makeUser();
  await provisionUser(id);
  return id;
}
const rows = (userId: string) => testDb.event.findMany({ where: { userId }, orderBy: { startsAt: "asc" } });
const base = { title: "Mine", startsAt: at("2026-12-08T09:00:00Z"), endsAt: at("2026-12-08T10:00:00Z"), kind: "MEETING" as const };

describe("calendar sync engine", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("imports the calendar on the first pull and keeps the sync position", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", title: "Standup", url: "https://meet.google.com/x" });
    cal.put({ externalId: "b", title: "Lunch" });
    await connectCalendar(u, "GOOGLE");
    const r = await pullChanges(u, "GOOGLE", cal);
    expect(r).toMatchObject({ created: 2, updated: 0, deleted: 0, status: "ok" });
    const events = await rows(u);
    expect(events.map((e) => [e.title, e.kind, e.externalId])).toEqual([["Standup", "MEETING", "a"], ["Lunch", "PERSONAL", "b"]]);
    const c = await testDb.calendarConnection.findUniqueOrThrow({ where: { userId_provider: { userId: u, provider: "GOOGLE" } } });
    expect(c.syncToken).toBe(`v${cal.version}`);
    expect(c.lastSyncedAt).toBeInstanceOf(Date);
    expect(c.lastError).toBeNull();
  });

  it("changes nothing when a second pull finds nothing new", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const before = await rows(u);
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, updated: 0, deleted: 0 });
    expect(await rows(u)).toEqual(before);
  });

  it("makes no duplicates when pulls repeat or run at the same time", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    for (const id of ["a", "b", "c"]) cal.put({ externalId: id });
    await connectCalendar(u, "GOOGLE");
    await Promise.all([pullChanges(u, "GOOGLE", cal), pullChanges(u, "GOOGLE", cal), pullChanges(u, "GOOGLE", cal)]);
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u)).map((e) => e.externalId).sort()).toEqual(["a", "b", "c"]);
  });

  it("applies a newer provider change, and ignores the echo of its own pushes", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.size).toBe(1);
    expect((await rows(u))[0]).toMatchObject({ externalId: "fake-1" });
    // Pulling right after our own push brings the same version back: nothing happens.
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, updated: 0 });
    await saveEvent(u, { ...base, id: e.id, title: "Renamed in Fern" });
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.get("fake-1")?.title).toBe("Renamed in Fern");
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, updated: 0 });
    // A real edit made in the provider's app arrives.
    cal.put({ externalId: "fake-1", title: "Renamed in Google" }, FAR_FUTURE);
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ updated: 1 });
    expect((await rows(u))[0].title).toBe("Renamed in Google");
  });

  it("keeps the later edit when both sides changed: a newer Fern edit is pushed, an older one is replaced", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);

    // Fern edit is newer than the provider's edit, and the push fails at first.
    await saveEvent(u, { ...base, id: e.id, title: "Fern wins" });
    cal.put({ externalId: "fake-1", title: "Google loses" }, "2020-01-01T00:00:00.000Z");
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.get("fake-1")?.title).toBe("Fern wins");
    expect((await rows(u))[0].title).toBe("Fern wins");

    // Provider edit is newer than the Fern edit.
    await saveEvent(u, { ...base, id: e.id, title: "Fern loses" });
    cal.put({ externalId: "fake-1", title: "Google wins" }, FAR_FUTURE);
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0].title).toBe("Google wins");
  });

  it("deletes the Fern event when the provider deletes it", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    cal.put({ externalId: "b" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    cal.drop("a");
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ deleted: 1 });
    expect((await rows(u)).map((e) => e.externalId)).toEqual(["b"]);
  });

  it("starts over with a full import when the sync position has expired, and removes what vanished meanwhile", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    cal.put({ externalId: "b" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    cal.drop("a");
    cal.put({ externalId: "c" });
    cal.expireToken = true;
    const r = await pullChanges(u, "GOOGLE", cal);
    expect(r).toMatchObject({ status: "ok" });
    expect((await rows(u)).map((e) => e.externalId).sort()).toEqual(["b", "c"]);
    const c = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    expect(c.syncToken).toBe(`v${cal.version}`);
  });

  it("marks the connection as needing a reconnect when the sign-in is revoked, without throwing", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    cal.failNext = new SyncAuthError("Google no longer allows access");
    await expect(pullChanges(u, "GOOGLE", cal)).resolves.toMatchObject({ status: "error" });
    const c = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    expect(c).toMatchObject({ status: "NEEDS_RECONNECT", lastError: "Google no longer allows access" });
    const calls = cal.calls.list;
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ status: "skipped" });
    expect(cal.calls.list).toBe(calls); // stopped until reconnect
    await connectCalendar(u, "GOOGLE");
    expect(await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ status: "ACTIVE", lastError: null });
  });

  it("records a temporary failure and recovers on the next pull", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    await connectCalendar(u, "GOOGLE");
    cal.failNext = new SyncRetryError("Google is busy");
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ status: "error" });
    expect(await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ status: "ACTIVE", lastError: "Google is busy" });
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ status: "ok", created: 1 });
    expect((await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).lastError).toBeNull();
  });

  it("does not leak unexpected error text into the stored error", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    cal.failNext = new Error("Bearer ya29.SECRET-TOKEN rejected");
    await pullChanges(u, "GOOGLE", cal);
    const c = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    expect(c.lastError).toBe("Sync failed unexpectedly");
  });

  it("refuses to edit or delete an event that is managed in the provider", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "r", title: "Fancy repeat", readOnly: true });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const [e] = await rows(u);
    await expect(saveEvent(u, { ...base, id: e.id, title: "Hacked" })).rejects.toThrow(/managed/i);
    await expect(deleteEvent(u, e.id)).rejects.toThrow(/managed/i);
    expect((await rows(u))[0].title).toBe("Fancy repeat");
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.calls.update).toBe(0);
  });

  it("never pushes events that existed before connecting", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await saveEvent(u, base);
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.calls.create).toBe(0);
    expect(cal.size).toBe(0);
  });

  it("links a new Fern event after pushing it, and a failed push leaves it saved and retries on the next pull", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    cal.failNext = new SyncRetryError("Google is busy");
    await expect(pushSaved(u, "GOOGLE", e.id, cal)).resolves.toBeUndefined();
    expect((await rows(u))[0]).toMatchObject({ title: "Mine", externalId: null });
    expect(cal.size).toBe(0);
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0].externalId).toBe("fake-1");
    expect(cal.size).toBe(1);
    expect(await rows(u)).toHaveLength(1);
  });

  it("pushes a deletion, and a failed deletion does not throw", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    const link = await linkOf(u, e.id);
    expect(link).toEqual({ provider: "GOOGLE", externalId: "fake-1" });
    await deleteEvent(u, e.id);
    await pushDeleted(u, link!.provider, link!.externalId, cal);
    expect(cal.size).toBe(0);
    cal.put({ externalId: "z" });
    cal.failNext = new SyncRetryError("Google is busy");
    await expect(pushDeleted(u, "GOOGLE", "z", cal)).resolves.toBeUndefined();
  });

  it("does nothing for a user who has not connected", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    const e = await saveEvent(u, base);
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ status: "skipped" });
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.calls).toEqual({ list: 0, create: 0, update: 0, remove: 0 });
  });

  it("keeps every event when disconnecting, makes them plain Fern events, and calls the provider nothing", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", readOnly: true });
    cal.put({ externalId: "b" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const calls = { ...cal.calls };
    await disconnectCalendar(u, "GOOGLE");
    expect(cal.calls).toEqual(calls);
    expect(await testDb.calendarConnection.count()).toBe(0);
    const events = await rows(u);
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.connectionId === null && e.externalId === null && e.readOnly === false)).toBe(true);
    await expect(saveEvent(u, { ...base, id: events[0].id, title: "Editable now" })).resolves.toBeTruthy();
  });

  it("keeps users apart", async () => {
    const a = await person();
    const b = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a1" });
    await connectCalendar(a, "GOOGLE");
    await pullChanges(a, "GOOGLE", cal);
    expect(await rows(b)).toEqual([]);
    expect(await pullChanges(b, "GOOGLE", cal)).toMatchObject({ status: "skipped" });
    await expect(linkOf(b, (await rows(a))[0].id)).resolves.toBeNull();
    await disconnectCalendar(b, "GOOGLE");
    expect((await rows(a))[0].externalId).toBe("a1");
  });
});
