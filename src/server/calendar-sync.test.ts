import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { FakeCalendar } from "@/lib/fern/calendar-sync/fake-adapter";
import { fernExternalId, SyncAuthError, SyncRetryError, SyncTokenError } from "@/lib/fern/calendar-sync/types";
import { connectCalendar, disconnectCalendar, linkOf, pullChanges, pushDeleted, pushSaved, recordSyncFailure } from "./calendar-sync";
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
    expect((await rows(u))[0]).toMatchObject({ externalId: fernExternalId(e.id) });
    // Pulling right after our own push brings the same version back: nothing happens.
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, updated: 0 });
    await saveEvent(u, { ...base, id: e.id, title: "Renamed in Fern" });
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.get(fernExternalId(e.id))?.title).toBe("Renamed in Fern");
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, updated: 0 });
    // A real edit made in the provider's app arrives.
    cal.put({ externalId: fernExternalId(e.id), title: "Renamed in Google" }, FAR_FUTURE);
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
    cal.put({ externalId: fernExternalId(e.id), title: "Google loses" }, "2020-01-01T00:00:00.000Z");
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.get(fernExternalId(e.id))?.title).toBe("Fern wins");
    expect((await rows(u))[0].title).toBe("Fern wins");

    // Provider edit is newer than the Fern edit.
    await saveEvent(u, { ...base, id: e.id, title: "Fern loses" });
    cal.put({ externalId: fernExternalId(e.id), title: "Google wins" }, FAR_FUTURE);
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
    // Saved, and already holding the id it will have in Google, but not created there yet.
    expect((await rows(u))[0]).toMatchObject({ title: "Mine", externalId: fernExternalId(e.id), externalUpdatedAt: null });
    expect(cal.size).toBe(0);
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0].externalUpdatedAt).toBeInstanceOf(Date);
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
    expect(link).toEqual({ provider: "GOOGLE", externalId: fernExternalId(e.id) });
    await deleteEvent(u, e.id);
    await pushDeleted(u, link!.provider, link!.externalId, cal);
    expect(cal.size).toBe(0);
    cal.put({ externalId: "z" });
    cal.failNext = new SyncRetryError("Google is busy");
    await expect(pushDeleted(u, "GOOGLE", "z", cal)).resolves.toBeUndefined();
  });

  it("removes an event from the provider when it was deleted in Fern while its first push was on the way", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    let refuseRemove = false;
    class SlowCreate extends FakeCalendar {
      async create(...args: Parameters<FakeCalendar["create"]>) {
        // Undo lands first: the provider has nothing to remove yet, so the deletion counts as done.
        const link = await linkOf(u, e.id);
        await deleteEvent(u, e.id);
        await pushDeleted(u, "GOOGLE", link!.externalId, this);
        refuseRemove = true;
        return super.create(...args);
      }
      async remove(...args: Parameters<FakeCalendar["remove"]>) {
        if (refuseRemove) {
          refuseRemove = false;
          throw new SyncRetryError("offline");
        }
        return super.remove(...args);
      }
    }
    const cal = new SlowCreate(oldClock);
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(await testDb.calendarDeletion.count({ where: { confirmedAt: null } })).toBe(1); // the retry failed, so it waits
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.size).toBe(0);
    expect(await rows(u)).toEqual([]);
  });

  it("removes it on the next sync when the answer to that push was lost", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    class LostAnswer extends FakeCalendar {
      async create(...args: Parameters<FakeCalendar["create"]>): Promise<never> {
        const link = await linkOf(u, e.id);
        await deleteEvent(u, e.id);
        await pushDeleted(u, "GOOGLE", link!.externalId, this);
        await super.create(...args);
        throw new SyncRetryError("timed out");
      }
    }
    const cal = new LostAnswer(oldClock);
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.size).toBe(1);
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.size).toBe(0);
    expect(await rows(u)).toEqual([]);
  });

  it("does not let a late answer to the first delete settle the one that still has to happen", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    let answer!: () => void;
    let firstDelete!: Promise<void>;
    let removes = 0;
    class LateAnswer extends FakeCalendar {
      async create(...args: Parameters<FakeCalendar["create"]>) {
        const link = await linkOf(u, e.id);
        await deleteEvent(u, e.id);
        firstDelete = pushDeleted(u, "GOOGLE", link!.externalId, this);
        while (!removes) await new Promise((r) => setTimeout(r, 5));
        return super.create(...args);
      }
      async remove(...args: Parameters<FakeCalendar["remove"]>) {
        removes += 1;
        if (removes === 1) return new Promise<void>((r) => (answer = r)); // nothing there yet, answered late
        if (removes === 2) throw new SyncRetryError("offline");
        return super.remove(...args);
      }
    }
    const cal = new LateAnswer(oldClock);
    await pushSaved(u, "GOOGLE", e.id, cal);
    answer();
    await firstDelete;
    expect(await testDb.calendarDeletion.count({ where: { confirmedAt: null } })).toBe(1);
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.size).toBe(0);
  });

  it("gives every reopened deletion a later mark than the last, even when the clock has not moved on", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    const ahead = new Date(Date.now() + 3_600_000);
    class LostAnswer extends FakeCalendar {
      async create(...args: Parameters<FakeCalendar["create"]>): Promise<never> {
        await deleteEvent(u, e.id);
        await testDb.calendarDeletion.updateMany({ data: { createdAt: ahead, confirmedAt: new Date() } });
        await super.create(...args);
        throw new SyncRetryError("timed out");
      }
    }
    await pushSaved(u, "GOOGLE", e.id, new LostAnswer(oldClock));
    expect(await testDb.calendarDeletion.findMany({ select: { createdAt: true, confirmedAt: true } })).toEqual([{ createdAt: new Date(ahead.getTime() + 1), confirmedAt: null }]);
  });

  it("records the deletion of an event whose first push is storing its outside id at that moment", async () => {
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    const externalId = fernExternalId(e.id);
    let deleting!: Promise<void>;
    await testDb.$transaction(async (tx) => {
      await tx.event.update({ where: { id: e.id }, data: { externalId } }); // the push's claim, not committed yet
      deleting = deleteEvent(u, e.id);
      await new Promise((r) => setTimeout(r, 300)); // long enough for the delete to have read the event
    });
    await deleting;
    expect(await testDb.calendarDeletion.findMany({ select: { externalId: true, confirmedAt: true } })).toEqual([{ externalId, confirmedAt: null }]);
  });

  it("keeps a failed deletion waiting, never re-imports it, and deletes it at the provider on the next sync", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    const link = await linkOf(u, e.id);
    await deleteEvent(u, e.id);
    expect(await testDb.calendarDeletion.count()).toBe(1);

    cal.failNext = new SyncRetryError("Google is busy");
    await pushDeleted(u, link!.provider, link!.externalId, cal);
    expect(cal.size).toBe(1); // still at Google
    expect(await testDb.calendarDeletion.count()).toBe(1);

    // Edited at Google meanwhile, and a reconnect forces a full import: the event still does not come back.
    cal.put({ externalId: link!.externalId, title: "Edited at Google" }, FAR_FUTURE);
    await connectCalendar(u, "GOOGLE");
    cal.failNext = null;
    const remove = cal.remove.bind(cal);
    let blockRemoves = true;
    cal.remove = async (id: string) => { if (blockRemoves) throw new SyncRetryError("Google is busy"); return remove(id); };
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, status: "error" });
    expect(await rows(u)).toHaveLength(0);
    expect(await testDb.calendarDeletion.count()).toBe(1);

    blockRemoves = false;
    expect(await pullChanges(u, "GOOGLE", cal)).toMatchObject({ created: 0, status: "ok" });
    expect(cal.size).toBe(0);
    expect(await rows(u)).toHaveLength(0);
    expect(await testDb.calendarDeletion.count({ where: { confirmedAt: null } })).toBe(0);
  });

  it("a successful deletion leaves nothing waiting, and an unlinked event leaves no record", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const plain = await saveEvent(u, base);
    await deleteEvent(u, plain.id);
    expect(await testDb.calendarDeletion.count({ where: { confirmedAt: null } })).toBe(0);
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    const link = await linkOf(u, e.id);
    await deleteEvent(u, e.id);
    await pushDeleted(u, link!.provider, link!.externalId, cal);
    expect(cal.size).toBe(0);
    expect(await testDb.calendarDeletion.count({ where: { confirmedAt: null } })).toBe(0);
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
    expect(events.every((e) => e.connectionId === null && e.readOnly === false)).toBe(true);
    expect(events.map((e) => e.externalId).sort()).toEqual(["a", "b"]); // remembered, so reconnecting can recognise them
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

describe("sync hardening", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function linkedPair(u: string, cal: FakeCalendar) {
    const a = await saveEvent(u, { ...base, title: "A" });
    const b = await saveEvent(u, { ...base, title: "B" });
    await pushSaved(u, "GOOGLE", a.id, cal);
    await pushSaved(u, "GOOGLE", b.id, cal);
    return { a, b };
  }

  it("keeps syncing when Google refuses one event, and does not retry that event forever", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const { a, b } = await linkedPair(u, cal);
    await saveEvent(u, { ...base, id: a.id, title: "A2" });
    await saveEvent(u, { ...base, id: b.id, title: "B2" });
    cal.rejectUpdates.add(fernExternalId(a.id)); // for example a meeting someone else organizes
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.get(fernExternalId(b.id))?.title).toBe("B2"); // the others still go out
    const c = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    expect(c.status).toBe("ACTIVE"); // not a reconnect problem
    expect(c.lastError).toMatch(/1 event/);
    const before = cal.calls.update;
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.calls.update).toBe(before); // settled, not retried every sync
    expect((await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).lastError).toBeNull();
  });

  it("keeps an event in Fern, unlinked, when Google will not create it", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    cal.rejectCreates = true;
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect((await rows(u))[0]).toMatchObject({ title: "Mine", connectionId: null, externalId: null });
    expect((await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).status).toBe("ACTIVE");
    cal.rejectCreates = false;
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.calls.create).toBe(1); // not retried
  });

  it("asks for a reconnect after repeated token failures, and a success starts the count again", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const status = async () => (await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } })).status;
    for (let i = 0; i < 2; i++) await recordSyncFailure(u, "GOOGLE", new SyncTokenError("Could not get a Google access token."));
    expect(await status()).toBe("ACTIVE");
    await pullChanges(u, "GOOGLE", cal); // success
    for (let i = 0; i < 2; i++) await recordSyncFailure(u, "GOOGLE", new SyncTokenError("Could not get a Google access token."));
    expect(await status()).toBe("ACTIVE");
    await recordSyncFailure(u, "GOOGLE", new SyncTokenError("Could not get a Google access token."));
    const c = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    expect(c.status).toBe("NEEDS_RECONNECT");
    expect(c.lastError).toMatch(/reconnect/i);
  });

  it("creates one Google event when two pushes of the same event run at once", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.createDelayMs = 30;
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await Promise.all([pushSaved(u, "GOOGLE", e.id, cal), pushSaved(u, "GOOGLE", e.id, cal)]);
    expect(cal.size).toBe(1);
    expect(await rows(u)).toHaveLength(1);
    expect((await rows(u))[0].externalId).toBe(fernExternalId(e.id));
  });

  it("does not import an event twice when a pull runs while its push is still in flight", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.createDelayMs = 60;
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    const push = pushSaved(u, "GOOGLE", e.id, cal);
    await sleep(15); // Google has stored it, the answer has not come back yet
    await pullChanges(u, "GOOGLE", cal);
    await push;
    expect(await rows(u)).toHaveLength(1);
    expect(cal.size).toBe(1);
  });

  it("does not duplicate events when a calendar is disconnected and connected again", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    cal.put({ externalId: "b" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const mine = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", mine.id, cal);
    await disconnectCalendar(u, "GOOGLE");
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const events = await rows(u);
    expect(events).toHaveLength(3);
    expect(events.every((x) => x.connectionId !== null)).toBe(true);
    expect(cal.size).toBe(3);
  });

  it("a reconnect takes a Google edit made while disconnected, and does not push the old copy back", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", title: "original" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    await disconnectCalendar(u, "GOOGLE");
    // Edited in Google after the import, before Fern connects again.
    cal.put({ externalId: "a", title: "changed" }, new Date(Date.now() - 60_000).toISOString());
    const updates = cal.calls.update;
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u)).map((e) => e.title)).toEqual(["changed"]);
    expect(cal.calls.update).toBe(updates);
    expect(cal.get("a")?.title).toBe("changed");
  });

  it("a reconnect makes a provider-managed event read-only again, even when Google did not change it", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", readOnly: true });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    await disconnectCalendar(u, "GOOGLE");
    expect((await rows(u))[0].readOnly).toBe(false);
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0]).toMatchObject({ readOnly: true });
    expect(cal.calls.update).toBe(0);
  });

  it("a Fern edit made while disconnected is still sent after reconnecting", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a", title: "original" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    await disconnectCalendar(u, "GOOGLE");
    const ev = (await rows(u))[0];
    await saveEvent(u, { ...base, id: ev.id, title: "edited in Fern", startsAt: ev.startsAt, endsAt: ev.endsAt });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    expect(cal.get("a")?.title).toBe("edited in Fern");
    expect((await rows(u))[0].title).toBe("edited in Fern");
  });

  it("an event imported from Google keeps its link and repeat when edited in Fern; Fern's own synced events change in full", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "g1", title: "Imported", url: "https://meet.google.com/abc" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const imported = (await rows(u))[0];
    const saved = await saveEvent(u, { ...base, id: imported.id, title: "Renamed", url: "https://example.com/other", repeat: "WEEKLY" });
    expect(saved).toMatchObject({ title: "Renamed", url: "https://meet.google.com/abc", repeat: "NONE", imported: true });

    const mine = await saveEvent(u, { ...base, title: "Mine" });
    await pushSaved(u, "GOOGLE", mine.id, cal);
    expect(await saveEvent(u, { ...base, id: mine.id, url: "https://example.com/x", repeat: "WEEKLY" })).toMatchObject({ url: "https://example.com/x", repeat: "WEEKLY", imported: false });
  });

  it("writes only title and time back to events that came from Google, and Fern's own events in full", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "g1", title: "Imported" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const imported = (await rows(u))[0];
    await saveEvent(u, { ...base, id: imported.id, title: "Imported, renamed" });
    await pushSaved(u, "GOOGLE", imported.id, cal);
    expect(cal.lastUpdate).toMatchObject({ externalId: "g1", opts: { fernOriginated: false } });

    const mine = await saveEvent(u, { ...base, title: "Mine" });
    await pushSaved(u, "GOOGLE", mine.id, cal);
    await saveEvent(u, { ...base, id: mine.id, title: "Mine, renamed" });
    await pushSaved(u, "GOOGLE", mine.id, cal);
    expect(cal.lastUpdate).toMatchObject({ externalId: fernExternalId(mine.id), opts: { fernOriginated: true } });
  });
});

describe("sync races", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("an edit saved while its push is out is still sent by the next sync", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);

    const update = cal.update.bind(cal);
    cal.update = async (...args: Parameters<FakeCalendar["update"]>) => {
      const r = await update(...args);
      await saveEvent(u, { ...base, id: e.id, title: "Saved mid-push" }); // lands before Google's answer is recorded
      return r;
    };
    await saveEvent(u, { ...base, id: e.id, title: "First edit" });
    await pushSaved(u, "GOOGLE", e.id, cal);
    expect(cal.get(fernExternalId(e.id))?.title).toBe("First edit");
    cal.update = update;

    await pullChanges(u, "GOOGLE", cal);
    expect(cal.get(fernExternalId(e.id))?.title).toBe("Saved mid-push");
    expect((await rows(u))[0].title).toBe("Saved mid-push");
  });

  it("a pull never overwrites an edit saved after it read the event, and sends that edit instead", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    cal.put({ externalId: fernExternalId(e.id), title: "Google edit" });

    // Save in Fern right after the pull has read the event and decided to replace it.
    let injected = false;
    const read = testDb.event.findUnique.bind(testDb.event);
    const spy = vi.spyOn(testDb.event, "findUnique").mockImplementation((async (args: Parameters<typeof read>[0]) => {
      const row = await read(args);
      if (!injected && row && !args.select) {
        injected = true;
        await saveEvent(u, { ...base, id: e.id, title: "Local edit" });
      }
      return row;
    }) as never);
    try {
      await pullChanges(u, "GOOGLE", cal);
    } finally {
      spy.mockRestore();
    }
    expect(injected).toBe(true);
    expect((await rows(u))[0].title).toBe("Local edit");
    expect(cal.get(fernExternalId(e.id))?.title).toBe("Local edit");
  });
});

describe("deletion races", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("an event deleted after a sync fetched it is not brought back by that sync", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "a" });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    const ev = (await rows(u))[0];
    await testDb.calendarConnection.updateMany({ data: { syncToken: null } });

    // Delete in Fern right after the sync has read which deletions are pending.
    const read = testDb.calendarDeletion.findMany.bind(testDb.calendarDeletion);
    const spy = vi.spyOn(testDb.calendarDeletion, "findMany").mockImplementationOnce((async (args: Parameters<typeof read>[0]) => {
      const snapshot = await read(args);
      await deleteEvent(u, ev.id);
      return snapshot;
    }) as never);
    try {
      await pullChanges(u, "GOOGLE", cal);
    } finally {
      spy.mockRestore();
    }
    expect(await rows(u)).toHaveLength(0);
    expect(cal.size).toBe(0); // and the same sync sent the deletion
  });

  it("a sync that fetched the event before another sync confirmed its deletion still skips it", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const e = await saveEvent(u, base);
    await pushSaved(u, "GOOGLE", e.id, cal);
    const link = await linkOf(u, e.id);
    await deleteEvent(u, e.id);
    await pushDeleted(u, link!.provider, link!.externalId, cal); // confirmed and settled
    // A slow sync still holding the event from before the delete:
    cal.put({ externalId: link!.externalId, title: "Stale copy" });
    await testDb.calendarConnection.updateMany({ data: { syncToken: null } });
    await pullChanges(u, "GOOGLE", cal);
    expect(await rows(u)).toHaveLength(0);
  });

  it("forgets confirmed deletions after a week", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    await connectCalendar(u, "GOOGLE");
    const conn = await testDb.calendarConnection.findFirstOrThrow();
    await testDb.calendarDeletion.createMany({ data: [
      { connectionId: conn.id, externalId: "old", confirmedAt: new Date(Date.now() - 8 * 86_400_000) },
      { connectionId: conn.id, externalId: "recent", confirmedAt: new Date() },
    ] });
    await pullChanges(u, "GOOGLE", cal);
    expect((await testDb.calendarDeletion.findMany()).map((d) => d.externalId)).toEqual(["recent"]);
  });
});

describe("series time zones", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("stores an imported series' zone, and a full import fills it in on a series imported before zones were kept", async () => {
    const u = await person();
    const cal = new FakeCalendar(oldClock);
    cal.put({ externalId: "s", repeat: "WEEKLY", timeZone: null });
    await connectCalendar(u, "GOOGLE");
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0].timeZone).toBeNull();

    // The migration's own statements (plain SQL, so updatedAt stays and the event does not look edited in Fern).
    cal.put({ externalId: "s", timeZone: "America/New_York" }, (await rows(u))[0].externalUpdatedAt!.toISOString());
    await testDb.$executeRaw`UPDATE "CalendarConnection" SET "syncToken" = NULL`;
    await testDb.$executeRaw`UPDATE "Event" SET "externalEtag" = NULL WHERE "connectionId" IS NOT NULL AND "externalId" IS NOT NULL`;
    await pullChanges(u, "GOOGLE", cal);
    expect((await rows(u))[0].timeZone).toBe("America/New_York");
  });

  it("the backfill also re-reads a series the old import stored as read-only", async () => {
    // Monday 18:00 in New York is Tuesday 07:00 in Singapore, so the old import (weekday in the viewer's zone)
    // could not map BYDAY=MO and kept it as a read-only single event.
    const u = await person();
    await connectCalendar(u, "GOOGLE");
    const cal = new FakeCalendar(oldClock);
    const remote = cal.put({ externalId: "weekly", startsAt: "2026-12-07T23:00:00.000Z", endsAt: "2026-12-08T00:00:00.000Z", repeat: "WEEKLY", timeZone: "America/New_York" });
    const conn = await testDb.calendarConnection.findFirstOrThrow({ where: { userId: u } });
    const at = new Date(remote.updatedAt);
    await testDb.event.create({ data: { userId: u, connectionId: conn.id, externalId: remote.externalId, externalEtag: remote.etag, externalUpdatedAt: at, updatedAt: at, title: remote.title, startsAt: new Date(remote.startsAt), endsAt: new Date(remote.endsAt), readOnly: true, repeat: "NONE", kind: "PERSONAL" } });

    await testDb.$executeRaw`UPDATE "CalendarConnection" SET "syncToken" = NULL`;
    await testDb.$executeRaw`UPDATE "Event" SET "externalEtag" = NULL WHERE "connectionId" IS NOT NULL AND "externalId" IS NOT NULL`;
    await pullChanges(u, "GOOGLE", cal);
    expect(await testDb.event.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ repeat: "WEEKLY", readOnly: false, timeZone: "America/New_York" });
  });
});
