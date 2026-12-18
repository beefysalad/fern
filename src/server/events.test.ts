import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { blockTimeForTask, deleteEvent, listEvents, saveEvent } from "./events";
import { updateTimeZone } from "./preferences";
import { provisionUser } from "./provision";
import { createTask } from "./tasks";

async function person(timeZone = "UTC") {
  const { id } = await makeUser();
  await provisionUser(id);
  if (timeZone !== "UTC") await updateTimeZone(id, timeZone);
  return id;
}
const at = (s: string) => new Date(s);

describe("events", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("keeps an event's task link when an edit leaves taskId out, and clears it only when asked", async () => {
    const a = await person();
    const task = await createTask(a, { title: "Write report" });
    const e = await saveEvent(a, { title: "Focus", taskId: task.id, startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "FOCUS" });
    // The calendar's edit dialog sends no taskId.
    expect(await saveEvent(a, { id: e.id, title: "Focus, renamed", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "FOCUS" })).toMatchObject({ taskId: task.id });
    expect(await saveEvent(a, { id: e.id, title: "Unlinked", taskId: null, startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "FOCUS" })).toMatchObject({ taskId: null });
  });

  it("saves an event and lists it", async () => {
    const a = await person();
    const e = await saveEvent(a, { title: "  Standup ", startsAt: at("2026-12-07T09:30:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "MEETING" });
    expect(e).toMatchObject({ title: "Standup", kind: "MEETING", taskId: null, startsAt: "2026-12-07T09:30:00.000Z", endsAt: "2026-12-07T10:00:00.000Z" });
    expect(await listEvents(a, { from: at("2026-12-07T00:00:00Z"), to: at("2026-12-08T00:00:00Z") })).toHaveLength(1);
  });

  it("overlap query includes an event crossing midnight on both days, and excludes neighbours", async () => {
    const a = await person();
    await saveEvent(a, { title: "Overnight", startsAt: at("2026-12-07T22:00:00Z"), endsAt: at("2026-12-08T02:00:00Z"), kind: "PERSONAL" });
    await saveEvent(a, { title: "Ends at midnight", startsAt: at("2026-12-06T22:00:00Z"), endsAt: at("2026-12-07T00:00:00Z"), kind: "PERSONAL" });
    const day = (d: string, n: string) => listEvents(a, { from: at(`${d}T00:00:00Z`), to: at(`${n}T00:00:00Z`) });
    expect((await day("2026-12-07", "2026-12-08")).map((e) => e.title)).toEqual(["Overnight"]);
    expect((await day("2026-12-08", "2026-12-09")).map((e) => e.title)).toEqual(["Overnight"]);
    expect((await day("2026-12-06", "2026-12-07")).map((e) => e.title)).toEqual(["Ends at midnight"]);
  });

  it("rejects an event that ends before or when it starts, and bad titles or kinds", async () => {
    const a = await person();
    const base = { title: "x", startsAt: at("2026-12-07T10:00:00Z"), endsAt: at("2026-12-07T11:00:00Z"), kind: "MEETING" as const };
    await expect(saveEvent(a, { ...base, endsAt: base.startsAt })).rejects.toThrow(/end/i);
    await expect(saveEvent(a, { ...base, endsAt: at("2026-12-07T09:00:00Z") })).rejects.toThrow(/end/i);
    await expect(saveEvent(a, { ...base, title: "  " })).rejects.toThrow(/title/i);
    await expect(saveEvent(a, { ...base, kind: "PARTY" as never })).rejects.toThrow(/kind/i);
    await expect(saveEvent(a, { ...base, startsAt: new Date("nope") })).rejects.toThrow();
    expect(await testDb.event.count()).toBe(0);
  });

  it("updates an event in place", async () => {
    const a = await person();
    const e = await saveEvent(a, { title: "Old", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "MEETING" });
    const u = await saveEvent(a, { id: e.id, title: "New", startsAt: at("2026-12-07T11:00:00Z"), endsAt: at("2026-12-07T12:00:00Z"), kind: "FOCUS" });
    expect(u).toMatchObject({ id: e.id, title: "New", kind: "FOCUS" });
    expect(await testDb.event.count()).toBe(1);
  });

  it("deletes an event", async () => {
    const a = await person();
    const e = await saveEvent(a, { title: "Gone", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "MEETING" });
    await deleteEvent(a, e.id);
    expect(await testDb.event.count()).toBe(0);
  });

  it("user A cannot see, change, delete or attach another user's event or task", async () => {
    const a = await person();
    const b = await person();
    const e = await saveEvent(b, { title: "B only", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "MEETING" });
    const bTask = await createTask(b, { title: "B's task" });
    expect(await listEvents(a, { from: at("2026-12-01T00:00:00Z"), to: at("2026-12-31T00:00:00Z") })).toEqual([]);
    await expect(saveEvent(a, { id: e.id, title: "Hijack", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "MEETING" })).rejects.toThrow(/not found/i);
    await expect(deleteEvent(a, e.id)).rejects.toThrow(/not found/i);
    await expect(saveEvent(a, { title: "Link", taskId: bTask.id, startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T10:00:00Z"), kind: "FOCUS" })).rejects.toThrow(/task/i);
    expect((await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).title).toBe("B only");
  });
});

describe("blockTimeForTask", () => {
  beforeEach(resetDb);

  it("blocks the next free 30-minute slot today in the user's zone and links the task", async () => {
    const a = await person("Asia/Manila"); // UTC+8
    const task = await createTask(a, { title: "Write report" });
    // 10:10 local on 2026-12-07 = 02:10Z. Next slot: 10:30 local = 02:30Z.
    const e = await blockTimeForTask(a, task.id, at("2026-12-07T02:10:00Z"));
    expect(e).toMatchObject({ title: "Focus: Write report", kind: "FOCUS", taskId: task.id, startsAt: "2026-12-07T02:30:00.000Z", endsAt: "2026-12-07T03:00:00.000Z" });
  });

  it("gives simultaneous requests different slots", async () => {
    const a = await person("Asia/Manila");
    const one = await createTask(a, { title: "One" });
    const two = await createTask(a, { title: "Two" });
    const three = await createTask(a, { title: "Three" });
    const now = at("2026-12-07T02:10:00Z");
    const blocked = await Promise.all([blockTimeForTask(a, one.id, now), blockTimeForTask(a, two.id, now), blockTimeForTask(a, three.id, now)]);
    expect(new Set(blocked.map((e) => e.startsAt)).size).toBe(3);
  });

  it("survives more simultaneous requests than the connection pool holds", async () => {
    const a = await person("Asia/Manila");
    const task = await createTask(a, { title: "Many" });
    // Ten is the pool's default size: work on a second connection would starve it and every request would time out.
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => blockTimeForTask(a, task.id, at("2026-12-07T00:10:00Z"))));
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    const starts = results.map((r) => (r as PromiseFulfilledResult<{ startsAt: string }>).value.startsAt);
    expect(new Set(starts).size).toBe(10);
  }, 30_000);

  it("skips a slot that is already taken", async () => {
    const a = await person("Asia/Manila");
    const task = await createTask(a, { title: "Deep work" });
    await saveEvent(a, { title: "Busy", startsAt: at("2026-12-07T02:30:00Z"), endsAt: at("2026-12-07T03:30:00Z"), kind: "MEETING" });
    const e = await blockTimeForTask(a, task.id, at("2026-12-07T02:10:00Z"));
    expect(e.startsAt).toBe("2026-12-07T03:30:00.000Z");
  });

  it("starts at 8:00 local when it is earlier than that", async () => {
    const a = await person("Asia/Manila");
    const task = await createTask(a, { title: "Early" });
    const e = await blockTimeForTask(a, task.id, at("2026-12-07T00:15:00Z")); // 08:15 local -> 08:30
    expect(e.startsAt).toBe("2026-12-07T00:30:00.000Z");
    const early = await blockTimeForTask(a, task.id, at("2026-12-06T21:00:00Z")); // 05:00 local -> 08:00
    expect(early.startsAt).toBe("2026-12-07T00:00:00.000Z");
  });

  it("fails when no slot is left before 19:00 local", async () => {
    const a = await person("Asia/Manila");
    const task = await createTask(a, { title: "Late" });
    await expect(blockTimeForTask(a, task.id, at("2026-12-07T11:00:00Z"))).rejects.toThrow(/slot/i); // 19:00 local
  });

  it("fails for another user's task and creates nothing", async () => {
    const a = await person();
    const b = await person();
    const bTask = await createTask(b, { title: "B's" });
    await expect(blockTimeForTask(a, bTask.id, at("2026-12-07T08:00:00Z"))).rejects.toThrow(/task/i);
    expect(await testDb.event.count()).toBe(0);
  });

  it("deleting the task keeps the event with no task", async () => {
    const a = await person();
    const task = await createTask(a, { title: "Temp" });
    const e = await blockTimeForTask(a, task.id, at("2026-12-07T08:00:00Z"));
    await testDb.task.delete({ where: { id: task.id } });
    expect(await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ taskId: null, title: "Focus: Temp" });
  });
});

describe("event links and repeats", () => {
  beforeEach(resetDb);
  const base = { title: "Standup", startsAt: at("2026-12-07T09:00:00Z"), endsAt: at("2026-12-07T09:30:00Z"), kind: "MEETING" as const };

  it("saves a cleaned link and a repeat rule, and returns them", async () => {
    const a = await person();
    const e = await saveEvent(a, { ...base, url: " meet.google.com/abc-defg ", repeat: "WEEKLY", repeatUntil: "2027-01-31" });
    expect(e).toMatchObject({ url: "https://meet.google.com/abc-defg", repeat: "WEEKLY", repeatUntil: "2027-01-31" });
  });

  it("defaults to no link and no repeat", async () => {
    const a = await person();
    expect(await saveEvent(a, base)).toMatchObject({ url: null, repeat: "NONE", repeatUntil: null });
  });

  it("rejects an unsafe link and saves nothing", async () => {
    const a = await person();
    await expect(saveEvent(a, { ...base, url: "javascript:alert(1)" })).rejects.toThrow(/link/i);
    expect(await testDb.event.count()).toBe(0);
  });

  it("rejects an unknown repeat and a malformed or too-early until date", async () => {
    const a = await person();
    await expect(saveEvent(a, { ...base, repeat: "YEARLY" as never })).rejects.toThrow(/repeat/i);
    await expect(saveEvent(a, { ...base, repeat: "DAILY", repeatUntil: "next friday" })).rejects.toThrow(/until/i);
    await expect(saveEvent(a, { ...base, repeat: "DAILY", repeatUntil: "2026-12-06" })).rejects.toThrow(/until/i);
    expect(await testDb.event.count()).toBe(0);
  });

  it("drops the until date when the event does not repeat", async () => {
    const a = await person();
    expect(await saveEvent(a, { ...base, repeat: "NONE", repeatUntil: "2027-01-31" })).toMatchObject({ repeat: "NONE", repeatUntil: null });
  });

  it("checks the until date against the event's day in the user's zone", async () => {
    const a = await person("Asia/Manila"); // 2026-12-06T23:00Z is 07:00 on the 7th in Manila
    const e = { ...base, startsAt: at("2026-12-06T23:00:00Z"), endsAt: at("2026-12-06T23:30:00Z"), repeat: "DAILY" as const };
    await expect(saveEvent(a, { ...e, repeatUntil: "2026-12-06" })).rejects.toThrow(/until/i);
    await expect(saveEvent(a, { ...e, repeatUntil: "2026-12-07" })).resolves.toBeTruthy();
  });

  it("lists a series that started before the range, and not one that already ended", async () => {
    const a = await person();
    await saveEvent(a, { ...base, title: "Running", startsAt: at("2026-11-02T09:00:00Z"), endsAt: at("2026-11-02T09:30:00Z"), repeat: "WEEKLY" });
    await saveEvent(a, { ...base, title: "Ended", startsAt: at("2026-11-02T09:00:00Z"), endsAt: at("2026-11-02T09:30:00Z"), repeat: "WEEKLY", repeatUntil: "2026-11-30" });
    const got = await listEvents(a, { from: at("2026-12-07T00:00:00Z"), to: at("2026-12-08T00:00:00Z") });
    expect(got.map((e) => e.title)).toEqual(["Running"]);
  });

  it("block time avoids a recurring occurrence", async () => {
    const a = await person("Asia/Manila");
    const task = await createTask(a, { title: "Deep work" });
    // Series started a week earlier at 10:30 local (02:30Z) and repeats weekly, so it is also busy on the 7th.
    await saveEvent(a, { ...base, title: "Weekly sync", startsAt: at("2026-11-30T02:30:00Z"), endsAt: at("2026-11-30T03:30:00Z"), repeat: "WEEKLY" });
    const e = await blockTimeForTask(a, task.id, at("2026-12-07T02:10:00Z"));
    expect(e.startsAt).toBe("2026-12-07T03:30:00.000Z");
  });
});

describe("events from an outside calendar", () => {
  beforeEach(resetDb);

  it("lists whether an event is read-only and which calendar it came from", async () => {
    const a = await person();
    const c = await testDb.calendarConnection.create({ data: { userId: a, provider: "GOOGLE" } });
    const start = at("2026-12-07T09:00:00Z");
    const end = at("2026-12-07T10:00:00Z");
    await testDb.event.create({ data: { userId: a, title: "Plain", kind: "MEETING", startsAt: start, endsAt: end } });
    await testDb.event.create({ data: { userId: a, title: "Imported", kind: "MEETING", startsAt: start, endsAt: end, connectionId: c.id, externalId: "g1", readOnly: true } });
    const got = await listEvents(a, { from: at("2026-12-07T00:00:00Z"), to: at("2026-12-08T00:00:00Z") });
    expect(got.map((e) => [e.title, e.readOnly, e.source])).toEqual([["Plain", false, null], ["Imported", true, "GOOGLE"]]);
  });
});
