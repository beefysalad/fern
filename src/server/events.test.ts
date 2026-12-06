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

