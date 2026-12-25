import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/calendar-sync-runner", () => ({ afterEventSaved: vi.fn(async () => {}) }));
import { afterEventSaved } from "@/server/calendar-sync-runner";
import type { McpAuth } from "@/server/api-tokens";
import { PAGE_LIMITS } from "@/lib/fern/page-doc";
vi.mock("@/server/pages", async () => {
  const actual = await vi.importActual<typeof import("@/server/pages")>("@/server/pages");
  return { ...actual, savePage: vi.fn(actual.savePage) };
});
import * as pagesServer from "@/server/pages";
import { allowedTools, looksInternal } from "./server";
import { writeTools } from "./write-tools";

const NOW = new Date("2026-12-08T23:30:00.000Z"); // Dec 8 in Los Angeles, Dec 9 in Auckland
const tool = (name: string) => writeTools.find((t) => t.name === name)!;
const authFor = (userId: string): McpAuth => ({ userId, canWrite: true, areas: ["sleep", "money", "vault", "pages"], key: { tokenId: "t" } });
const run = (name: string, userId: string, args: unknown = {}) => tool(name).run(authFor(userId), args);

async function person(timeZone = "America/Los_Angeles") {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone } });
  return user.id;
}
const counts = async () => ({
  task: await testDb.task.count(), event: await testDb.event.count(), bill: await testDb.bill.count(),
  sub: await testDb.subscription.count(), tx: await testDb.transaction.count(), page: await testDb.page.count(),
  vault: await testDb.vaultItem.count(), log: await testDb.habitLog.count(), night: await testDb.sleepNight.count(), flow: await testDb.flowSession.count(),
});

beforeEach(async () => {
  vi.mocked(afterEventSaved).mockReset();
  vi.mocked(afterEventSaved).mockResolvedValue(undefined);
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("write tools: shape", () => {
  it("all write, right areas, nothing deletes", () => {
    expect(writeTools.map((t) => t.name).sort()).toEqual(
      ["add_bill", "add_event", "add_expense", "add_subscription", "add_task", "add_vault_item", "append_to_page", "complete_task", "create_page", "finish_flow", "going_to_bed", "log_habit", "log_night", "move_page", "pause_flow", "pay_bill", "rename_page", "replace_page_section", "restore_page", "resume_flow", "save_briefing", "set_vault_done", "set_vault_watch_link", "skip_break", "start_flow", "trash_page", "update_event", "update_night", "update_task"],
    );
    expect(writeTools.every((t) => t.write)).toBe(true);
    expect(writeTools.some((t) => /delete|remove/i.test(t.name))).toBe(false);
    expect(writeTools.filter((t) => /trash/i.test(t.name)).map((t) => t.name)).toEqual(["trash_page"]);
    const areas = Object.fromEntries(writeTools.map((t) => [t.name, t.area]));
    expect(tool("set_vault_watch_link")).toMatchObject({ destructive: true, write: true, area: "vault" });
    expect(areas).toMatchObject({ add_bill: "money", add_subscription: "money", add_expense: "money", create_page: "pages", add_vault_item: "vault", log_night: "sleep", update_night: "sleep", going_to_bed: "sleep", pay_bill: "money", set_vault_done: "vault", set_vault_watch_link: "vault", append_to_page: "pages", replace_page_section: "pages", rename_page: "pages", move_page: "pages", trash_page: "pages", restore_page: "pages", add_task: null, complete_task: null, update_task: null, add_event: null, update_event: null, log_habit: null, start_flow: null, finish_flow: null, save_briefing: null, pause_flow: null, resume_flow: null, skip_break: null });
  });
});

describe("happy paths", () => {
  it("add_task and complete_task", async () => {
    const u = await person();
    const list = await testDb.list.create({ data: { userId: u, name: "L", color: "#ffffff" } });
    const t = (await run("add_task", u, { title: " Buy milk ", description: "2%", dueDate: "2026-12-10", dueTime: "09:30", listId: list.id })) as { id: string };
    expect(t).toEqual({ id: t.id, title: "Buy milk", status: "NOT_STARTED", dueDate: "2026-12-10", dueTime: "09:30", listId: list.id });
    const row = await testDb.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(row).toMatchObject({ title: "Buy milk", description: "2%", listId: list.id, dueTime: 570, userId: u });
    expect(row.dueDate?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    const done = await run("complete_task", u, { id: t.id });
    expect(done).toMatchObject({ id: t.id, done: true, title: "Buy milk", status: "DONE", dueDate: "2026-12-10", dueTime: "09:30", listId: list.id });
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("DONE");
    await run("complete_task", u, { id: t.id });
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("DONE");
  });

  it("add_event converts times in the user's zone", async () => {
    const u = await person();
    await run("add_event", u, { title: "Standup", date: "2026-12-10", start: "09:00", end: "09:30", kind: "FOCUS" });
    const e = await testDb.event.findFirstOrThrow({ where: { userId: u } });
    expect(e.startsAt.toISOString()).toBe("2026-12-10T17:00:00.000Z");
    expect(e.endsAt.toISOString()).toBe("2026-12-10T17:30:00.000Z");
    expect(e.kind).toBe("FOCUS");
  });

  it("money tools store cents", async () => {
    const u = await person();
    await run("add_expense", u, { name: "Lunch", amount: 15.49, date: "2026-12-08", category: "FOOD" });
    await run("add_bill", u, { name: "Rent", amount: 1200, dueDate: "2026-12-31" });
    await run("add_subscription", u, { name: "Music", amount: 9.99, renewsOn: "2027-01-05", interval: "YEARLY" });
    expect(await testDb.transaction.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ amountCents: 1549, category: "FOOD" });
    expect(await testDb.bill.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ amountCents: 120000, category: "OTHER" });
    expect(await testDb.subscription.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ amountCents: 999, interval: "YEARLY" });
  });

  it("create_page stores blocks and plainText", async () => {
    const u = await person();
    const { id } = (await run("create_page", u, { title: "Notes", markdown: "# Head\n\nbody needle" })) as { id: string };
    const p = await testDb.page.findUniqueOrThrow({ where: { id } });
    expect(p.title).toBe("Notes");
    expect(p.revision).toBe(2);
    expect((p.doc as { type: string }[])[0].type).toBe("heading");
    expect(p.plainText).toContain("needle");
  });

  it("add_vault_item", async () => {
    const u = await person();
    await run("add_vault_item", u, { kind: "ARTICLE", title: "Read me", url: "https://example.com/a" });
    expect(await testDb.vaultItem.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ title: "Read me", kind: "ARTICLE" });
  });

  it("log_habit only logs done, idempotently, even concurrently", async () => {
    const u = await person();
    const h = await testDb.habit.create({ data: { userId: u, name: "Run", position: 0 } });
    await run("log_habit", u, { habitId: h.id, done: true });
    await run("log_habit", u, { habitId: h.id, done: true });
    await Promise.all([run("log_habit", u, { habitId: h.id, done: true }), run("log_habit", u, { habitId: h.id, done: true })]);
    const logs = await testDb.habitLog.findMany({ where: { userId: u } });
    expect(logs).toHaveLength(1);
    expect(logs[0].date.toISOString()).toBe("2026-12-08T00:00:00.000Z"); // today in Los Angeles
    expect(logs[0].status).toBe("DONE");
  });

  const T = new Date("2026-12-08T00:00:00.000Z");
  const water = (u: string) => testDb.habit.create({ data: { userId: u, name: "Water", position: 0, target: 5, step: 1, unit: "liters" } });

  it("log_habit amount adds to the day", async () => {
    const u = await person();
    const h = await water(u);
    await run("log_habit", u, { habitId: h.id, amount: 1 });
    const r = await run("log_habit", u, { habitId: h.id, amount: 1 });
    expect(r).toMatchObject({ habitId: h.id, date: "2026-12-08", name: "Water", amount: 2, target: 5, unit: "liters", done: false, skipped: false });
    expect(await testDb.habitLog.findFirstOrThrow({ where: { habitId: h.id } })).toMatchObject({ amount: 2, status: "DONE" });
  });

  it("log_habit amount reaching the target is done", async () => {
    const u = await person();
    const h = await water(u);
    const r = await run("log_habit", u, { habitId: h.id, amount: 5 });
    expect(r).toMatchObject({ amount: 5, done: true });
  });

  it("log_habit negative amount corrects, and 0 removes the log", async () => {
    const u = await person();
    const h = await water(u);
    await run("log_habit", u, { habitId: h.id, amount: 3 });
    expect(await run("log_habit", u, { habitId: h.id, amount: -1 })).toMatchObject({ amount: 2 });
    const r = await run("log_habit", u, { habitId: h.id, amount: -5 });
    expect(r).toMatchObject({ amount: null, done: false, skipped: false });
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("log_habit amount on a habit with no target is rejected", async () => {
    const u = await person();
    const h = await testDb.habit.create({ data: { userId: u, name: "Run", position: 0 } });
    await expect(run("log_habit", u, { habitId: h.id, amount: 1 })).rejects.toThrow("This habit has no amount to add to");
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("log_habit done:true still sets the whole target", async () => {
    const u = await person();
    const h = await water(u);
    const r = await run("log_habit", u, { habitId: h.id, done: true });
    expect(r).toMatchObject({ amount: 5, target: 5, done: true });
  });

  it("log_habit done:false reopens a done day; done:false on an empty day is fine", async () => {
    const u = await person();
    const h = await testDb.habit.create({ data: { userId: u, name: "Run", position: 0 } });
    await run("log_habit", u, { habitId: h.id, done: true });
    expect(await run("log_habit", u, { habitId: h.id, done: false })).toMatchObject({ done: false, skipped: false, amount: null });
    expect(await testDb.habitLog.count()).toBe(0);
    expect(await run("log_habit", u, { habitId: h.id, done: false })).toMatchObject({ done: false });
  });

  it("log_habit skip:true is idempotent", async () => {
    const u = await person();
    const h = await water(u);
    await testDb.habitLog.create({ data: { userId: u, habitId: h.id, date: T, status: "DONE", amount: 2 } });
    const r1 = await run("log_habit", u, { habitId: h.id, skip: true });
    const r2 = await run("log_habit", u, { habitId: h.id, skip: true });
    expect(r1).toMatchObject({ skipped: true, done: false, amount: null });
    expect(r2).toEqual(r1);
    expect(await testDb.habitLog.findMany({ where: { habitId: h.id } })).toHaveLength(1);
  });

  it("log_habit refuses a negative amount on a skipped day and leaves it skipped", async () => {
    const u = await person();
    const h = await water(u);
    await run("log_habit", u, { habitId: h.id, skip: true });
    await expect(run("log_habit", u, { habitId: h.id, amount: -1 })).rejects.toThrow("That day is skipped; reopen it with done false first.");
    expect(await testDb.habitLog.findFirstOrThrow({ where: { habitId: h.id } })).toMatchObject({ status: "SKIPPED" });
    await expect(run("log_habit", u, { habitId: h.id, amount: 1 })).resolves.toBeDefined();
  });

  it("log_habit rejects zero actions, and rejects two", async () => {
    const u = await person();
    const h = await water(u);
    await expect(run("log_habit", u, { habitId: h.id })).rejects.toThrow("Give exactly one of done, amount or skip");
    await expect(run("log_habit", u, { habitId: h.id, done: true, amount: 1 })).rejects.toThrow("Give exactly one of done, amount or skip");
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("log_habit amount 0 and non-integer are rejected", async () => {
    const u = await person();
    const h = await water(u);
    await expect(run("log_habit", u, { habitId: h.id, amount: 0 })).rejects.toThrow("Amount cannot be 0");
    await expect(run("log_habit", u, { habitId: h.id, amount: 1.5 })).rejects.toThrow();
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("log_habit done:true on a habit with a target meets the target, and stays put when repeated", async () => {
    const u = await person();
    const h = await testDb.habit.create({ data: { userId: u, name: "Water", position: 0, target: 2000, unit: "ml" } });
    await testDb.habitLog.create({ data: { userId: u, habitId: h.id, date: new Date("2026-12-08T00:00:00.000Z"), status: "DONE", amount: 500 } });
    await run("log_habit", u, { habitId: h.id, done: true });
    await run("log_habit", u, { habitId: h.id, done: true });
    const logs = await testDb.habitLog.findMany({ where: { userId: u } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ status: "DONE", amount: 2000 });
  });

  it("add_event on a DST day uses the right offsets", async () => {
    const u = await person();
    await run("add_event", u, { title: "Spring", date: "2027-03-14", start: "09:00", end: "10:00" }); // PDT from Mar 14 2027
    await run("add_event", u, { title: "Fall", date: "2026-11-01", start: "09:00", end: "10:00" }); // PST after Nov 1 2026 2am
    const rows = await testDb.event.findMany({ where: { userId: u }, orderBy: { startsAt: "asc" } });
    expect(rows.map((r) => r.startsAt.toISOString())).toEqual(["2026-11-01T17:00:00.000Z", "2027-03-14T16:00:00.000Z"]);
  });

  it("start_flow and finish_flow", async () => {
    const u = await person();
    await run("start_flow", u, { label: "Deep work" });
    expect(await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ label: "Deep work", endedAt: null });
    vi.setSystemTime(new Date(NOW.getTime() + 10 * 60_000));
    await run("finish_flow", u, {});
    expect((await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).endedAt).not.toBeNull();
  });

  it("log_night: bed after noon is the evening before, in the user's zone", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    const n = await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } });
    expect(n.awakeAt.toISOString()).toBe("2026-12-08T15:00:00.000Z");
    expect(n.asleepAt.toISOString()).toBe("2026-12-08T07:00:00.000Z");
    expect(n.wakeOn.toISOString()).toBe("2026-12-08T00:00:00.000Z");
  });

  it("log_night: a bed time before noon is the same day as waking", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "00:30", wake: "07:00" });
    const n = await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } });
    expect(n.asleepAt.toISOString()).toBe("2026-12-08T08:30:00.000Z");
  });
});

describe("finish_flow and log_night guards", () => {
  it("refuses to finish a session under a minute and keeps the row", async () => {
    const u = await person();
    await run("start_flow", u, {});
    vi.setSystemTime(new Date(NOW.getTime() + 30_000));
    await expect(run("finish_flow", u, {})).rejects.toThrow(/under a minute/);
    expect(await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ endedAt: null });
  });

  it("finishing over a minute keeps whole minutes; with none running it does nothing", async () => {
    const u = await person();
    await run("finish_flow", u, {});
    expect(await testDb.flowSession.count()).toBe(0);
    await run("start_flow", u, {});
    vi.setSystemTime(new Date(NOW.getTime() + 150_000));
    await run("finish_flow", u, {});
    expect(await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ minutes: 2 });
  });

  it("log_night is create-only per wake day", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    const first = await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } });
    await expect(run("log_night", u, { wakeOn: "2026-12-08", bed: "22:00", wake: "06:00" })).rejects.toThrow("A night is already logged for that day. Edit it in the Fern app.");
    expect(await testDb.sleepNight.findMany({ where: { userId: u } })).toEqual([first]);
    await run("log_night", u, { wakeOn: "2026-12-07", bed: "23:00", wake: "07:00" });
    expect(await testDb.sleepNight.count()).toBe(2);
  });
});

describe("update_night", () => {
  it("update_night replaces the times of an existing night", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    const first = await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } });
    const r = await run("update_night", u, { wakeOn: "2026-12-08", bed: "22:00", wake: "06:00" }) as { id: string; minutes: number };
    expect(r.id).toBe(first.id);
    const rows = await testDb.sleepNight.findMany({ where: { userId: u } });
    expect(rows).toHaveLength(1);
    expect(rows[0].asleepAt.toISOString()).toBe("2026-12-08T06:00:00.000Z");
    expect(rows[0].awakeAt.toISOString()).toBe("2026-12-08T14:00:00.000Z");
    expect(rows[0].source).toBe("EDITED");
  });

  it("log_night stores MANUAL", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    expect((await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } })).source).toBe("MANUAL");
  });

  it("update_night on a day with no night says to use log_night", async () => {
    const u = await person();
    const other = await person();
    await run("log_night", other, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    await expect(run("update_night", u, { wakeOn: "2026-12-08", bed: "22:00", wake: "06:00" })).rejects.toThrow("No night is logged for that day; use log_night");
    expect(await testDb.sleepNight.count({ where: { userId: u } })).toBe(0);
    expect((await testDb.sleepNight.findFirstOrThrow({ where: { userId: other } })).asleepAt.toISOString()).toBe("2026-12-08T07:00:00.000Z");
  });

  it("update_night keeps the 12:00 bed-time rule", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    await run("update_night", u, { wakeOn: "2026-12-08", bed: "00:30", wake: "07:00" });
    expect((await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } })).asleepAt.toISOString()).toBe("2026-12-08T08:30:00.000Z");
    await run("update_night", u, { wakeOn: "2026-12-08", bed: "23:30", wake: "07:00" });
    expect((await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } })).asleepAt.toISOString()).toBe("2026-12-08T07:30:00.000Z");
  });

  it("update_night rejects a night over 16 hours", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    const before = await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } });
    await expect(run("update_night", u, { wakeOn: "2026-12-08", bed: "12:00", wake: "07:00" })).rejects.toThrow("A night can be at most 16 hours");
    expect(await testDb.sleepNight.findFirstOrThrow({ where: { userId: u } })).toEqual(before);
  });

  it("log_night still refuses a second night", async () => {
    const u = await person();
    await run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" });
    await expect(run("log_night", u, { wakeOn: "2026-12-08", bed: "22:00", wake: "06:00" })).rejects.toThrow("A night is already logged for that day");
    expect(await testDb.sleepNight.count({ where: { userId: u } })).toBe(1);
  });
});

describe("concurrency guards", () => {
  it("two concurrent log_night calls for one empty day: one wins, the first call's times stay", async () => {
    const u = await person();
    const [a, b] = await Promise.allSettled([
      run("log_night", u, { wakeOn: "2026-12-08", bed: "23:00", wake: "07:00" }),
      run("log_night", u, { wakeOn: "2026-12-08", bed: "22:00", wake: "06:00" }),
    ]);
    const results = [a, b];
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason.message).toBe("A night is already logged for that day. Edit it in the Fern app.");
    const rows = await testDb.sleepNight.findMany({ where: { userId: u } });
    expect(rows).toHaveLength(1);
    const winner = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ asleepAt: Date }>).value;
    expect(rows[0].asleepAt.toISOString()).toBe(new Date(winner.asleepAt).toISOString());
  });

  it("finish_flow racing start_flow never deletes the new session", async () => {
    for (let i = 0; i < 15; i++) {
      const u = await person();
      await Promise.allSettled([run("finish_flow", u, {}), run("start_flow", u, {})]);
      expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(1);
    }
  });

  it("start_flow refuses while a short session sits stale-paused, and keeps it", async () => {
    const u = await person();
    await testDb.flowSession.create({ data: { userId: u, focusMinutes: 25, breakMinutes: 5, startedAt: new Date(NOW.getTime() - 13 * 3_600_000 - 30_000), pausedAt: new Date(NOW.getTime() - 13 * 3_600_000) } });
    await expect(run("start_flow", u, {})).rejects.toThrow("A paused Flow session is waiting. Open Fern to clear it.");
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(1);
  });

  it("start_flow still settles an expired session and starts", async () => {
    const u = await person();
    await testDb.flowSession.create({ data: { userId: u, focusMinutes: 25, breakMinutes: 5, startedAt: new Date(NOW.getTime() - 2 * 3_600_000) } });
    await run("start_flow", u, {});
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(2);
  });
});

describe("validation writes nothing", () => {
  it("rejects bad input", async () => {
    const u = await person();
    const bad: [string, unknown][] = [
      ["add_expense", { name: "x", amount: -5, date: "2026-12-08" }],
      ["add_expense", { name: "x", amount: 0, date: "2026-12-08" }],
      ["add_expense", { name: "x", amount: Infinity, date: "2026-12-08" }],
      ["add_expense", { name: "x", amount: 5, date: "2026-13-40" }],
      ["add_expense", { name: "x", amount: 5, date: "12/08/2026" }],
      ["add_bill", { name: "  ", amount: 5, dueDate: "2026-12-08" }],
      ["add_subscription", { name: "x", amount: -1, renewsOn: "2026-12-08", interval: "MONTHLY" }],
      ["add_task", { title: "" }],
      ["add_task", { title: "x".repeat(201) }],
      ["add_task", { title: "x", dueDate: "2026-02-30" }],
      ["add_task", { title: "x", dueTime: "09:00" }],
      ["add_task", { title: "x", dueDate: "2026-12-10", dueTime: "25:00" }],
      ["add_event", { title: "x", date: "2026-12-10", start: "10:00", end: "09:00" }],
      ["add_event", { title: "x", date: "2026-12-10", start: "10:00", end: "10:00" }],
      ["add_event", { title: "x", date: "2026/12/10", start: "10:00", end: "11:00" }],
      ["add_event", { title: "x", date: "2026-12-10", start: "9am", end: "11:00" }],
      ["add_event", { title: "", date: "2026-12-10", start: "10:00", end: "11:00" }],
      ["create_page", { title: "x", markdown: "x".repeat(PAGE_LIMITS.bytes + 1) }],
      ["add_vault_item", { kind: "ARTICLE", title: "" }],
      ["add_expense", { name: "x", amount: 1e12, date: "2026-12-08" }],
      ["add_expense", { name: "x", amount: NaN, date: "2026-12-08" }],
      ["add_task", { title: "x", dueDate: "2026-12-10", dueTime: "25:99" }],
      ["add_task", { title: "x", surprise: 1 }],
      ["create_page", { title: "  ", markdown: "hi" }],
      ["log_night", { wakeOn: "2026-12-8", bed: "23:00", wake: "07:00" }],
      ["log_night", { wakeOn: "2026-12-08", bed: "23:60", wake: "07:00" }],
    ];
    for (const [name, args] of bad) {
      await expect(run(name, u, args), `${name} ${JSON.stringify(args)}`).rejects.toThrow();
    }
    expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
  });

  it("rounds to cents and refuses amounts that round to zero", async () => {
    const u = await person();
    await expect(run("add_expense", u, { name: "x", amount: 0.001, date: "2026-12-08" })).rejects.toThrow();
    expect(await testDb.transaction.count()).toBe(0);
  });
});

describe("ownership", () => {
  it("add_task with another user's list fails like a missing list", async () => {
    const a = await person(), b = await person();
    const list = await testDb.list.create({ data: { userId: b, name: "B", color: "#ffffff" } });
    const foreign = await run("add_task", a, { title: "x", listId: list.id }).catch((e: Error) => e.message);
    const missing = await run("add_task", a, { title: "x", listId: "nope" }).catch((e: Error) => e.message);
    expect(foreign).toBe(missing);
    expect(foreign).toMatch(/not found/i);
    expect(await testDb.task.count()).toBe(0);
  });

  it("complete_task with another user's task fails like a missing one and changes nothing", async () => {
    const a = await person(), b = await person();
    const t = await testDb.task.create({ data: { userId: b, title: "B's" } });
    const foreign = await run("complete_task", a, { id: t.id }).catch((e: Error) => e.message);
    const missing = await run("complete_task", a, { id: "nope" }).catch((e: Error) => e.message);
    expect(foreign).toBe(missing);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("NOT_STARTED");
  });

  it("log_habit with another user's habit fails like a missing one and logs nothing", async () => {
    const a = await person(), b = await person();
    const h = await testDb.habit.create({ data: { userId: b, name: "B's", position: 0 } });
    const foreign = await run("log_habit", a, { habitId: h.id, done: true }).catch((e: Error) => e.message);
    const missing = await run("log_habit", a, { habitId: "nope", done: true }).catch((e: Error) => e.message);
    expect(foreign).toBe(missing);
    expect(await testDb.habitLog.count()).toBe(0);
  });

  it("create_page with another user's parent throws Page not found and creates nothing", async () => {
    const a = await person(), b = await person();
    const parent = await testDb.page.create({ data: { userId: b, title: "B" } });
    await expect(run("create_page", a, { title: "x", markdown: "hi", parentId: parent.id })).rejects.toThrow("Page not found");
    expect(await testDb.page.count()).toBe(1);
  });
});

describe("save_briefing", () => {
  const briefing = (over: Record<string, unknown> = {}) => ({
    kind: "DAILY", title: "Morning", summary: "Two things need you.",
    sections: [{ heading: "Needs you", group: "needs", items: [{ text: "Reply to Sam", source: "Gmail" }] }],
    sources: ["Gmail"], ...over,
  });

  it("saves, returns { id, replaced: false }, and replaces on a second save", async () => {
    const u = await person();
    const first = (await run("save_briefing", u, briefing())) as { id: string; replaced: boolean };
    expect(first).toEqual({ id: expect.any(String), replaced: false });
    const second = (await run("save_briefing", u, briefing({ title: "Updated" }))) as { id: string; replaced: boolean };
    expect(second).toEqual({ id: first.id, replaced: true });
    expect(await testDb.briefing.findMany({ where: { userId: u } })).toMatchObject([{ title: "Updated" }]);
  });

  it("defaults forDate to today in the user's time zone", async () => {
    const la = await person("America/Los_Angeles");
    const nz = await person("Pacific/Auckland");
    await run("save_briefing", la, briefing());
    await run("save_briefing", nz, briefing());
    const dates = async (userId: string) => (await testDb.briefing.findMany({ where: { userId } })).map((b) => b.forDate.toISOString().slice(0, 10));
    expect(await dates(la)).toEqual(["2026-12-08"]);
    expect(await dates(nz)).toEqual(["2026-12-09"]);
  });

  it("refuses an over-limit argument, naming the limit, and writes nothing", async () => {
    const u = await person();
    await expect(run("save_briefing", u, briefing({ title: "x".repeat(121) }))).rejects.toThrow(/at most 120 characters/);
    expect(await testDb.briefing.count()).toBe(0);
  });
});

describe("going_to_bed", () => {
  it("going_to_bed stores one BED_TAP signal at now", async () => {
    const u = await person();
    const out = (await run("going_to_bed", u, {})) as { recorded: boolean; at: string };
    const rows = await testDb.sleepSignal.findMany({ where: { userId: u } });
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("BED_TAP");
    expect(rows[0].at.toISOString()).toBe(NOW.toISOString());
    expect(out).toEqual({ recorded: true, at: NOW.toISOString() });
  });

  it("going_to_bed is registered under the sleep area", () => {
    expect(tool("going_to_bed")).toMatchObject({ area: "sleep", write: true });
  });
});

describe("pause, resume and skip break", () => {
  const stale = (u: string) => testDb.flowSession.create({ data: { userId: u, focusMinutes: 25, breakMinutes: 5, startedAt: new Date(NOW.getTime() - 13 * 3_600_000 - 30_000), pausedAt: new Date(NOW.getTime() - 13 * 3_600_000) } });

  it("pause_flow then resume_flow round-trips a running session", async () => {
    const u = await person();
    await run("start_flow", u, {});
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    expect(await run("pause_flow", u, {})).toMatchObject({ running: false, paused: true });
    expect((await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).pausedAt).not.toBeNull();
    expect(await run("resume_flow", u, {})).toMatchObject({ running: true, paused: false });
    expect((await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).pausedAt).toBeNull();
  });

  it("pause_flow and resume_flow leave a stale-paused short session in place and say to open Fern", async () => {
    const u = await person();
    await stale(u);
    await expect(run("pause_flow", u, {})).rejects.toThrow("Open Fern to clear it.");
    await expect(run("resume_flow", u, {})).rejects.toThrow("Open Fern to clear it.");
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(1);
  });

  it("pause_flow does nothing when no session runs", async () => {
    const u = await person();
    expect(await run("pause_flow", u, {})).toMatchObject({ running: false, paused: false });
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(0);
  });

  it("skip_break clears the break", async () => {
    const u = await person();
    await testDb.flowSession.create({ data: { userId: u, focusMinutes: 25, breakMinutes: 5, startedAt: new Date(NOW.getTime() - 30 * 60_000), endedAt: new Date(NOW.getTime() - 60_000), minutes: 25, breakEndsAt: new Date(NOW.getTime() + 4 * 60_000) } });
    await run("skip_break", u, {});
    expect((await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).breakEndsAt).toBeNull();
  });

  it("start_flow with taskId starts on that task", async () => {
    const u = await person();
    const list = await testDb.list.create({ data: { userId: u, name: "L", color: "#ffffff" } });
    const task = await testDb.task.create({ data: { userId: u, listId: list.id, title: "Write" } });
    await run("start_flow", u, { taskId: task.id });
    expect(await testDb.flowSession.findFirstOrThrow({ where: { userId: u } })).toMatchObject({ taskId: task.id, label: "Write" });
  });

  it("start_flow with another user's taskId is refused", async () => {
    const u = await person();
    const other = await makeUser();
    const list = await testDb.list.create({ data: { userId: other.id, name: "L", color: "#ffffff" } });
    const task = await testDb.task.create({ data: { userId: other.id, listId: list.id, title: "Theirs" } });
    await expect(run("start_flow", u, { taskId: task.id })).rejects.toThrow("Not found");
    expect(await testDb.flowSession.count({ where: { userId: u } })).toBe(0);
  });
});

describe("update_task", () => {
  const mk = async (u: string, data: Record<string, unknown> = {}) =>
    testDb.task.create({ data: { userId: u, title: "Old", description: "d", dueDate: new Date("2026-12-10T00:00:00.000Z"), dueTime: 570, ...data } });
  const row = (id: string) => testDb.task.findUniqueOrThrow({ where: { id } });

  it("update_task changes only the given fields", async () => {
    const u = await person();
    const list = await testDb.list.create({ data: { userId: u, name: "L", color: "#ffffff" } });
    const t = await mk(u, { listId: list.id });
    const r = await run("update_task", u, { id: t.id, title: " New " });
    expect(r).toEqual({ id: t.id, title: "New", status: "NOT_STARTED", dueDate: "2026-12-10", dueTime: "09:30", listId: list.id });
    expect(await row(t.id)).toMatchObject({ title: "New", description: "d", dueTime: 570, listId: list.id });
  });

  it("update_task with status NOT_STARTED reopens a done task", async () => {
    const u = await person();
    const t = await mk(u, { status: "DONE", doneAt: new Date() });
    const r = await run("update_task", u, { id: t.id, status: "NOT_STARTED" });
    expect(r).toMatchObject({ status: "NOT_STARTED" });
    expect((await row(t.id)).doneAt).toBeNull();
  });

  it("update_task with dueDate null clears the date and the time", async () => {
    const u = await person();
    const t = await mk(u);
    const r = await run("update_task", u, { id: t.id, dueDate: null });
    expect(r).toMatchObject({ dueDate: null, dueTime: null });
    expect(await row(t.id)).toMatchObject({ dueDate: null, dueTime: null });
  });

  it("update_task with dueDate null and a non-null dueTime is rejected", async () => {
    const u = await person();
    const t = await mk(u);
    await expect(run("update_task", u, { id: t.id, dueDate: null, dueTime: "10:00" })).rejects.toThrow("A time needs a date");
    expect(await row(t.id)).toMatchObject({ dueTime: 570 });
  });

  it("update_task dueTime alone edits the time on the existing date", async () => {
    const u = await person();
    const t = await mk(u);
    expect(await run("update_task", u, { id: t.id, dueTime: "14:15" })).toMatchObject({ dueDate: "2026-12-10", dueTime: "14:15" });
  });

  it("update_task dueTime on a task with no date is rejected", async () => {
    const u = await person();
    const t = await mk(u, { dueDate: null, dueTime: null });
    await expect(run("update_task", u, { id: t.id, dueTime: "14:15" })).rejects.toThrow("A time needs a date");
  });

  it("update_task dueTime null clears only the time", async () => {
    const u = await person();
    const t = await mk(u);
    expect(await run("update_task", u, { id: t.id, dueTime: null })).toMatchObject({ dueDate: "2026-12-10", dueTime: null });
  });

  it("update_task on a task with no date and no time reads back nulls", async () => {
    const u = await person();
    const t = await mk(u, { dueDate: null, dueTime: null });
    expect(await run("update_task", u, { id: t.id, title: "Still none" })).toEqual({ id: t.id, title: "Still none", status: "NOT_STARTED", dueDate: null, dueTime: null, listId: null });
  });

  it("update_task null clears description and listId", async () => {
    const u = await person();
    const list = await testDb.list.create({ data: { userId: u, name: "L", color: "#ffffff" } });
    const t = await mk(u, { listId: list.id });
    const r = await run("update_task", u, { id: t.id, description: null, listId: null });
    expect(r).toMatchObject({ listId: null });
    expect(await row(t.id)).toMatchObject({ description: null, listId: null });
  });

  it("update_task rejects an empty patch", async () => {
    const u = await person();
    const t = await mk(u);
    await expect(run("update_task", u, { id: t.id })).rejects.toThrow("Nothing to update");
  });

  it("update_task refuses another user's task and another user's listId", async () => {
    const a = await person(), b = await person();
    const t = await mk(b);
    const foreign = await run("update_task", a, { id: t.id, title: "x" }).catch((e: Error) => e.message);
    const missing = await run("update_task", a, { id: "nope", title: "x" }).catch((e: Error) => e.message);
    expect(foreign).toBe(missing);
    expect(foreign).toMatch(/not found/i);
    expect((await row(t.id)).title).toBe("Old");
    const theirList = await testDb.list.create({ data: { userId: b, name: "L", color: "#ffffff" } });
    const mine = await mk(a);
    await expect(run("update_task", a, { id: mine.id, listId: theirList.id })).rejects.toThrow(/not found/i);
    expect((await row(mine.id)).listId).toBeNull();
  });
});

describe("events", () => {
  const seed = async (u: string, extra: Record<string, unknown> = {}) =>
    testDb.event.create({ data: { userId: u, title: "Gym", startsAt: new Date("2026-12-10T17:00:00.000Z"), endsAt: new Date("2026-12-10T18:00:00.000Z"), kind: "PERSONAL", ...extra } });

  it("update_event keeps taskId, url, repeat and repeatUntil it was not given", async () => {
    const u = await person();
    const task = await testDb.task.create({ data: { userId: u, title: "T" } });
    const e = await seed(u, { taskId: task.id, url: "https://x.example/a", repeat: "WEEKLY", repeatUntil: new Date("2027-01-31T00:00:00.000Z") });
    const r = await run("update_event", u, { id: e.id, title: "Gym 2" });
    expect(r).toMatchObject({ id: e.id, title: "Gym 2", kind: "PERSONAL", repeat: "WEEKLY", repeatUntil: "2027-01-31", url: "https://x.example/a", taskId: task.id });
    const row = await testDb.event.findUniqueOrThrow({ where: { id: e.id } });
    expect(row).toMatchObject({ taskId: task.id, url: "https://x.example/a", repeat: "WEEKLY" });
    expect(row.repeatUntil?.toISOString()).toBe("2027-01-31T00:00:00.000Z");
  });

  it("update_event null clears url, repeatUntil and taskId", async () => {
    const u = await person();
    const task = await testDb.task.create({ data: { userId: u, title: "T" } });
    const e = await seed(u, { taskId: task.id, url: "https://x.example/a", repeat: "WEEKLY", repeatUntil: new Date("2027-01-31T00:00:00.000Z") });
    const r = await run("update_event", u, { id: e.id, url: null, repeatUntil: null, taskId: null });
    expect(r).toMatchObject({ url: null, repeatUntil: null, taskId: null, repeat: "WEEKLY" });
  });

  it("update_event changes the time of day of a repeating event but refuses to change its date", async () => {
    const u = await person();
    const e = await seed(u, { repeat: "DAILY" });
    await run("update_event", u, { id: e.id, start: "10:00", end: "11:30" });
    const row = await testDb.event.findUniqueOrThrow({ where: { id: e.id } });
    expect(row.startsAt.toISOString()).toBe("2026-12-10T18:00:00.000Z");
    expect(row.endsAt.toISOString()).toBe("2026-12-10T19:30:00.000Z");
    await expect(run("update_event", u, { id: e.id, date: "2026-12-11" })).rejects.toThrow(/Fern app/);
  });

  it("update_event refuses a time patch on an event that runs past midnight, but a title patch works", async () => {
    const u = await person(); // Los Angeles: 22:00 Dec 10 to 00:30 Dec 11
    const a = await seed(u, { startsAt: new Date("2026-12-11T06:00:00.000Z"), endsAt: new Date("2026-12-11T08:30:00.000Z") });
    await expect(run("update_event", u, { id: a.id, start: "23:15" })).rejects.toThrow("Edit events that run past midnight in the Fern app.");
    // 23 hours: 22:00 Dec 10 to 21:00 Dec 11
    const b = await seed(u, { startsAt: new Date("2026-12-11T06:00:00.000Z"), endsAt: new Date("2026-12-12T05:00:00.000Z") });
    await expect(run("update_event", u, { id: b.id, start: "20:00" })).rejects.toThrow("Edit events that run past midnight in the Fern app.");
    await expect(run("update_event", u, { id: b.id, date: "2026-12-12" })).rejects.toThrow("Edit events that run past midnight in the Fern app.");
    const rowB = await testDb.event.findUniqueOrThrow({ where: { id: b.id } });
    expect(rowB.startsAt.toISOString()).toBe("2026-12-11T06:00:00.000Z");
    expect(rowB.endsAt.toISOString()).toBe("2026-12-12T05:00:00.000Z");
    await run("update_event", u, { id: b.id, title: "Late" });
    const after = await testDb.event.findUniqueOrThrow({ where: { id: b.id } });
    expect(after).toMatchObject({ title: "Late" });
    expect(after.startsAt.toISOString()).toBe("2026-12-11T06:00:00.000Z");
    expect(after.endsAt.toISOString()).toBe("2026-12-12T05:00:00.000Z");
  });

  it("update_event on a one-off event can change the date", async () => {
    const u = await person();
    const e = await seed(u);
    await run("update_event", u, { id: e.id, date: "2026-12-12" });
    const row = await testDb.event.findUniqueOrThrow({ where: { id: e.id } });
    expect(row.startsAt.toISOString()).toBe("2026-12-12T17:00:00.000Z");
    expect(row.endsAt.toISOString()).toBe("2026-12-12T18:00:00.000Z");
  });

  it("update_event refuses a readOnly event and an event with a stored timeZone", async () => {
    const u = await person();
    const a = await seed(u, { readOnly: true });
    const b = await seed(u, { timeZone: "Europe/Paris" });
    await expect(run("update_event", u, { id: a.id, title: "x" })).rejects.toThrow(/source calendar/);
    await expect(run("update_event", u, { id: b.id, title: "x" })).rejects.toThrow(/source calendar/);
  });

  it("update_event refuses url, repeat and repeatUntil on an imported one-off but allows title and time", async () => {
    const u = await person();
    const c = await testDb.calendarConnection.create({ data: { userId: u, provider: "GOOGLE" } });
    const e = await seed(u, { connectionId: c.id, externalId: "gcal-abc" });
    await expect(run("update_event", u, { id: e.id, url: "https://x.example/a" })).rejects.toThrow("Change that on the outside calendar.");
    await expect(run("update_event", u, { id: e.id, repeat: "WEEKLY" })).rejects.toThrow("Change that on the outside calendar.");
    await expect(run("update_event", u, { id: e.id, repeatUntil: "2027-01-31" })).rejects.toThrow("Change that on the outside calendar.");
    expect(await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ url: null, repeat: "NONE", title: "Gym" });
    await run("update_event", u, { id: e.id, title: "Gym 2", start: "10:00", end: "11:00" });
    expect(await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ title: "Gym 2", startsAt: new Date("2026-12-10T18:00:00.000Z") });
  });

  it("update_event still edits url and repeat on a Fern-created event that was pushed out", async () => {
    const u = await person();
    const c = await testDb.calendarConnection.create({ data: { userId: u, provider: "GOOGLE" } });
    const e = await seed(u, { connectionId: c.id });
    await testDb.event.update({ where: { id: e.id }, data: { externalId: e.id.replace(/-/g, "").toLowerCase() } });
    await run("update_event", u, { id: e.id, url: "https://x.example/a", repeat: "WEEKLY" });
    expect(await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ url: "https://x.example/a", repeat: "WEEKLY" });
  });

  it("update_event rejects an empty patch, an end before start, and another user's event", async () => {
    const u = await person();
    const other = await person();
    const e = await seed(u);
    const theirs = await seed(other);
    await expect(run("update_event", u, { id: e.id })).rejects.toThrow("Nothing to update");
    await expect(run("update_event", u, { id: e.id, end: "09:00" })).rejects.toThrow(/end after/);
    await expect(run("update_event", u, { id: theirs.id, title: "x" })).rejects.toThrow("Event not found");
    expect((await testDb.event.findUniqueOrThrow({ where: { id: theirs.id } })).title).toBe("Gym");
  });

  it("add_event with repeat and url stores them", async () => {
    const u = await person();
    await run("add_event", u, { title: "Sync", date: "2026-12-10", start: "09:00", end: "09:30", repeat: "WEEKDAYS", repeatUntil: "2027-03-01", url: "https://meet.example/x" });
    const row = await testDb.event.findFirstOrThrow({ where: { userId: u } });
    expect(row).toMatchObject({ repeat: "WEEKDAYS", url: "https://meet.example/x" });
    expect(row.repeatUntil?.toISOString()).toBe("2027-03-01T00:00:00.000Z");
  });

  it("add_event and update_event schedule the outside-calendar push", async () => {
    const u = await person();
    const added = (await run("add_event", u, { title: "A", date: "2026-12-10", start: "09:00", end: "10:00" })) as { id: string };
    await vi.waitFor(() => expect(afterEventSaved).toHaveBeenCalledWith(u, added.id));
    await run("update_event", u, { id: added.id, title: "B" });
    await vi.waitFor(() => expect(afterEventSaved).toHaveBeenCalledTimes(2));
    expect(afterEventSaved).toHaveBeenLastCalledWith(u, added.id);
  });

  it("a failing push does not fail the tool", async () => {
    const u = await person();
    vi.mocked(afterEventSaved).mockRejectedValue(new Error("boom"));
    await expect(run("add_event", u, { title: "A", date: "2026-12-10", start: "09:00", end: "10:00" })).resolves.toMatchObject({ id: expect.any(String) });
    await vi.waitFor(() => expect(afterEventSaved).toHaveBeenCalledTimes(1));
  });
});

describe("pay_bill and set_vault_done", () => {
  const mkBill = async (userId: string, taskId?: string) =>
    testDb.bill.create({ data: { userId, name: "Rent", category: "HOUSING", amountCents: 120000, dueDate: new Date("2026-12-31T00:00:00.000Z"), taskId } });

  it("pay_bill pays an unpaid bill, records an expense and completes a linked task", async () => {
    const u = await person();
    const task = await testDb.task.create({ data: { userId: u, title: "Pay rent" } });
    const bill = await mkBill(u, task.id);
    expect(await run("pay_bill", u, { id: bill.id })).toEqual({ id: bill.id, status: "paid", nextId: null, nextDue: null });
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: bill.id } })).paidAt).not.toBeNull();
    const txs = await testDb.transaction.findMany({ where: { userId: u } });
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ billId: bill.id, amountCents: 120000 });
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("DONE");
  });

  it("pay_bill on a paid bill says already_paid and records nothing new", async () => {
    const u = await person();
    const bill = await mkBill(u);
    await run("pay_bill", u, { id: bill.id });
    expect(await run("pay_bill", u, { id: bill.id })).toEqual({ id: bill.id, status: "already_paid", nextId: null, nextDue: null });
    expect(await testDb.transaction.count()).toBe(1);
  });

  it("adds a repeating bill, wants the real amount when it changes, and returns the next one", async () => {
    const u = await person();
    const { id } = (await run("add_bill", u, { name: "Card", amount: 8450, dueDate: "2026-12-28", repeat: "MONTHLY", amountVaries: true })) as { id: string };
    await expect(run("pay_bill", u, { id })).rejects.toThrow(/amount/);
    expect(await testDb.transaction.count()).toBe(0);
    const paid = (await run("pay_bill", u, { id, amount: 9100.5 })) as { nextId: string };
    expect(paid).toMatchObject({ status: "paid", nextDue: "2027-01-28" });
    expect(await testDb.bill.findUniqueOrThrow({ where: { id: paid.nextId } })).toMatchObject({ amountCents: 910050, repeat: "MONTHLY", amountVaries: true });
    expect((await testDb.transaction.findFirstOrThrow({ where: { billId: id } })).amountCents).toBe(910050);
    expect(await run("pay_bill", u, { id })).toMatchObject({ status: "already_paid" });
  });

  it("pay_bill with a missing id says Bill not found", async () => {
    const u = await person();
    await expect(run("pay_bill", u, { id: "nope" })).rejects.toThrow("Bill not found");
    expect(await testDb.transaction.count()).toBe(0);
  });

  it("pay_bill with another user's bill says Bill not found and changes nothing", async () => {
    const u = await person();
    const other = await person();
    const task = await testDb.task.create({ data: { userId: other, title: "Pay rent" } });
    const bill = await mkBill(other, task.id);
    await expect(run("pay_bill", u, { id: bill.id })).rejects.toThrow("Bill not found");
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: bill.id } })).paidAt).toBeNull();
    expect(await testDb.transaction.count()).toBe(0);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).status).not.toBe("DONE");
  });

  it("set_vault_done marks done and reopens", async () => {
    const u = await person();
    const item = await testDb.vaultItem.create({ data: { userId: u, kind: "ARTICLE", title: "Read me" } });
    expect(await run("set_vault_done", u, { id: item.id, done: true })).toEqual({ id: item.id, title: "Read me", done: true });
    expect((await testDb.vaultItem.findUniqueOrThrow({ where: { id: item.id } })).doneAt).not.toBeNull();
    expect(await run("set_vault_done", u, { id: item.id, done: false })).toEqual({ id: item.id, title: "Read me", done: false });
    expect((await testDb.vaultItem.findUniqueOrThrow({ where: { id: item.id } })).doneAt).toBeNull();
  });

  it("set_vault_done refuses another user's item", async () => {
    const u = await person();
    const other = await person();
    const item = await testDb.vaultItem.create({ data: { userId: other, kind: "ARTICLE", title: "Theirs" } });
    await expect(run("set_vault_done", u, { id: item.id, done: true })).rejects.toThrow("Vault item not found");
    expect((await testDb.vaultItem.findUniqueOrThrow({ where: { id: item.id } })).doneAt).toBeNull();
  });
});

describe("page tools", () => {
  const mk = async (u: string, title: string, parentId?: string) =>
    ((await run("create_page", u, { title, markdown: `body of ${title}`, parentId })) as { id: string }).id;
  const row = (id: string) => testDb.page.findUniqueOrThrow({ where: { id } });

  it("append_to_page adds blocks after the existing ones and bumps the revision", async () => {
    const u = await person();
    const id = await mk(u, "Notes");
    const before = await row(id);
    const out = await run("append_to_page", u, { id, markdown: "second para" });
    const after = await row(id);
    expect(out).toEqual({ id, title: "Notes", revision: before.revision + 1 });
    expect(after.revision).toBe(before.revision + 1);
    const docs = after.doc as { type: string }[];
    expect(docs.length).toBe((before.doc as unknown[]).length + 1);
    expect(JSON.stringify(docs.slice(0, (before.doc as unknown[]).length))).toBe(JSON.stringify(before.doc));
    expect(after.plainText).toContain("second para");
    expect(after.plainText).toContain("body of Notes");
  });

  it("append_to_page retries once on a revision conflict", async () => {
    const u = await person();
    const id = await mk(u, "Notes");
    const actual = await vi.importActual<typeof import("@/server/pages")>("@/server/pages");
    vi.mocked(pagesServer.savePage).mockImplementationOnce(async (...args) => {
      await testDb.page.update({ where: { id }, data: { revision: { increment: 1 } } });
      return actual.savePage(...args);
    });
    await run("append_to_page", u, { id, markdown: "late" });
    expect((await row(id)).plainText).toContain("late");
  });

  it("append_to_page fails clearly after the retry also conflicts", async () => {
    const u = await person();
    const id = await mk(u, "Notes");
    const before = await row(id);
    const conflict = { ok: false as const, conflict: true as const, latest: { title: "Notes", doc: [], revision: 9 } };
    vi.mocked(pagesServer.savePage).mockResolvedValueOnce(conflict).mockResolvedValueOnce(conflict);
    await expect(run("append_to_page", u, { id, markdown: "x" })).rejects.toThrow("The page changed while saving; try again");
    expect((await row(id)).revision).toBe(before.revision);
  });

  it("append_to_page rejects markdown over the page limit", async () => {
    const u = await person();
    const id = await mk(u, "Notes");
    await expect(run("append_to_page", u, { id, markdown: "x".repeat(PAGE_LIMITS.bytes + 1) })).rejects.toThrow();
  });

  describe("replace_page_section", () => {
    const plan = async (u: string) => {
      const { id } = (await run("create_page", u, { title: "Ticket", markdown: "# Why\n\nbecause\n\n# Plan\n\nold\n\n# After\n\nkeep" })) as { id: string };
      return { id, before: await row(id) };
    };

    it("changes one section, keeps the other blocks, and returns the new revision for the next edit", async () => {
      const u = await person();
      const { id, before } = await plan(u);
      const out = await run("replace_page_section", u, { id, heading: "Plan", markdown: "- [ ] new", revision: before.revision });
      const after = await row(id);
      expect(out).toEqual({ id, title: "Ticket", revision: before.revision + 1 });
      expect(after.revision).toBe(before.revision + 1);
      expect(after.plainText).toBe("Why because Plan new After keep");
      const [was, is] = [before.doc as unknown[], after.doc as unknown[]];
      expect([...is.slice(0, 3), ...is.slice(-2)]).toEqual([...was.slice(0, 3), ...was.slice(-2)]);
      await run("replace_page_section", u, { id, heading: "After", markdown: "more", revision: after.revision });
      expect((await row(id)).plainText).toBe("Why because Plan new After more");
    });

    it("changes nothing when the page was edited after it was read", async () => {
      const u = await person();
      const { id, before } = await plan(u);
      await run("append_to_page", u, { id, markdown: "typed by hand" });
      const edited = await row(id);
      await expect(run("replace_page_section", u, { id, heading: "Plan", markdown: "x", revision: before.revision })).rejects.toThrow("The page has changed since you read it");
      expect(await row(id)).toEqual(edited);
    });

    it("changes nothing when an edit lands during the save, and does not try again", async () => {
      const u = await person();
      const { id, before } = await plan(u);
      const actual = await vi.importActual<typeof import("@/server/pages")>("@/server/pages");
      vi.mocked(pagesServer.savePage).mockClear();
      vi.mocked(pagesServer.savePage).mockImplementationOnce(async (...args) => {
        await testDb.page.update({ where: { id }, data: { revision: { increment: 1 } } });
        return actual.savePage(...args);
      });
      await expect(run("replace_page_section", u, { id, heading: "Plan", markdown: "x", revision: before.revision })).rejects.toThrow("The page has changed since you read it");
      expect(pagesServer.savePage).toHaveBeenCalledTimes(1);
      expect((await row(id)).doc).toEqual(before.doc);
    });

    it("refuses a page that get_page could not show whole", async () => {
      const u = await person();
      const { id } = await plan(u);
      await run("append_to_page", u, { id, markdown: "x".repeat(50_001) });
      const { revision } = await row(id);
      await expect(run("replace_page_section", u, { id, heading: "Plan", markdown: "x", revision })).rejects.toThrow("This page is too long to edit in parts");
      expect((await row(id)).revision).toBe(revision);
    });

    it("refuses another person's page and one in the trash", async () => {
      const u = await person();
      const { id, before } = await plan(u);
      const args = { id, heading: "Plan", markdown: "x", revision: before.revision };
      await expect(run("replace_page_section", await person(), args)).rejects.toThrow("Page not found");
      await run("trash_page", u, { id });
      await expect(run("replace_page_section", u, args)).rejects.toThrow("Page not found");
      expect((await row(id)).doc).toEqual(before.doc);
    });

    it("needs write access and Pages, says it can overwrite, and passes its refusals on in full", async () => {
      const auth = authFor("u");
      const names = (a: McpAuth) => allowedTools(a).map((t) => t.name);
      expect(names(auth)).toContain("replace_page_section");
      expect(names({ ...auth, canWrite: false })).not.toContain("replace_page_section");
      expect(names({ ...auth, areas: ["sleep"] })).not.toContain("replace_page_section");
      expect(tool("replace_page_section").destructive).toBe(true);
      const u = await person();
      const { id, before } = await plan(u);
      const refused = async (args: object) => ((await run("replace_page_section", u, { id, heading: "Plan", markdown: "x", revision: before.revision, ...args }).catch((e: Error) => e)) as Error).message;
      for (const args of [{ revision: 99 }, { heading: "Nope" }, { markdown: "# Plan" }, { markdown: " " }]) expect(looksInternal(await refused(args))).toBe(false);
    });
  });

  it("rename_page changes only the title and keeps the doc", async () => {
    const u = await person();
    const id = await mk(u, "Old");
    const before = await row(id);
    const out = await run("rename_page", u, { id, title: " New " });
    const after = await row(id);
    expect(out).toEqual({ id, title: "New", revision: before.revision + 1 });
    expect(after.title).toBe("New");
    expect(after.doc).toEqual(before.doc);
  });

  it("move_page with only parentId puts the page last under it", async () => {
    const u = await person();
    const p = await mk(u, "P");
    await mk(u, "C1", p);
    const c2 = await mk(u, "C2", p);
    const x = await mk(u, "X");
    await run("move_page", u, { id: x, parentId: p });
    const x2 = await row(x);
    expect(x2.parentId).toBe(p);
    expect(x2.position).toBe((await row(c2)).position + 1);
  });

  it("move_page with only position keeps the parent", async () => {
    const u = await person();
    const p = await mk(u, "P");
    const a = await mk(u, "A", p);
    const b = await mk(u, "B", p);
    await run("move_page", u, { id: b, position: 0 });
    expect((await row(b)).parentId).toBe(p);
    expect((await row(b)).position).toBeLessThan((await row(a)).position);
  });

  it("move_page with neither is rejected, and parentId null moves to the top level", async () => {
    const u = await person();
    const p = await mk(u, "P");
    const c = await mk(u, "C", p);
    await expect(run("move_page", u, { id: c })).rejects.toThrow("Give a parentId, a position or both");
    expect((await row(c)).parentId).toBe(p);
    await run("move_page", u, { id: c, parentId: null });
    expect((await row(c)).parentId).toBeNull();
  });

  it("trash_page trashes the branch, list_trash-shaped data shows the root, restore_page brings it back", async () => {
    const u = await person();
    const p = await mk(u, "P");
    const c = await mk(u, "C", p);
    expect(await run("trash_page", u, { id: p })).toEqual({ id: p });
    expect((await row(p)).deletedAt).not.toBeNull();
    expect((await row(c)).deletedAt).not.toBeNull();
    expect((await row(c)).trashRootId).toBe(p);
    await expect(run("restore_page", u, { id: c })).rejects.toThrow("Page not found");
    expect((await row(c)).deletedAt).not.toBeNull();
    expect(await run("restore_page", u, { id: p })).toEqual({ id: p });
    expect((await row(p)).deletedAt).toBeNull();
    const kid = await row(c);
    expect(kid.deletedAt).toBeNull();
    expect(kid.parentId).toBe(p);
  });

  it("trash_page of another user's page is refused", async () => {
    const a = await person();
    const b = await person();
    const id = await mk(b, "Theirs");
    await expect(run("trash_page", a, { id })).rejects.toThrow("Page not found");
    expect((await row(id)).deletedAt).toBeNull();
  });

  it("descriptions explain the branch and list_trash", () => {
    for (const n of ["trash_page", "restore_page"]) expect(tool(n).description).toMatch(/whole branch/i);
    expect(tool("restore_page").description).toMatch(/list_trash/);
  });
});

describe("Vault watch links", () => {
  it("adds an item with a trimmed, normalized watch_url separate from its saved page", async () => {
    const u = await person();
    const result = await run("add_vault_item", u, {
      kind: "SERIES", title: "Series", url: "https://example.com/title", watch_url: " https://WATCH.example/episode#start ",
    });
    const row = await testDb.vaultItem.findFirstOrThrow({ where: { userId: u } });
    expect(result).toEqual({ id: row.id, status: "created" });
    expect(row).toMatchObject({
      url: "https://example.com/title", urlKey: "example.com/title",
      watchLinks: [{ label: null, url: "https://watch.example/episode#start" }],
    });
    expect(await run("add_vault_item", u, {
      kind: "SERIES", title: "Series", url: "https://example.com/title", watch_url: "https://new.example/",
    })).toEqual({ id: row.id, status: "duplicate" });
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ watchLinks: row.watchLinks });
  });

  it("refuses an invalid watch_url without saving an item", async () => {
    const u = await person();
    for (const watch_url of ["", "https:example.com", "javascript:alert(1)", "https://user@example.com", "https://example.com/a b"]) {
      await expect(run("add_vault_item", u, { kind: "MOVIE", title: "Movie", watch_url })).rejects.toThrow(/web address/);
    }
    expect(await testDb.vaultItem.count()).toBe(0);
  });

  it("sets a default watch link, replaces it with its label intact, and clears it to promote the next link", async () => {
    const u = await person();
    const item = await testDb.vaultItem.create({ data: { userId: u, kind: "SERIES", title: "Series" } });
    expect(await run("set_vault_watch_link", u, { id: item.id, url: " https://WATCH.example " })).toEqual({
      id: item.id, title: "Series", watchLinks: [{ label: null, url: "https://watch.example/" }],
    });
    const backup = { label: "Backup", url: "https://backup.example/" };
    await testDb.vaultItem.update({ where: { id: item.id }, data: { watchLinks: [{ label: "Stream", url: "https://watch.example/" }, backup] } });
    expect(await run("set_vault_watch_link", u, { id: item.id, url: "https://new.example/episode" })).toEqual({
      id: item.id, title: "Series", watchLinks: [{ label: "Stream", url: "https://new.example/episode" }, backup],
    });
    expect(await run("set_vault_watch_link", u, { id: item.id, url: null })).toEqual({
      id: item.id, title: "Series", watchLinks: [backup],
    });
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ watchLinks: [backup] });
    expect(await run("set_vault_watch_link", u, { id: item.id, url: null })).toEqual({
      id: item.id, title: "Series", watchLinks: [],
    });
  });

  it("refuses missing or another user's id", async () => {
    const u = await person();
    const other = await person();
    const watchLinks = [{ label: null, url: "https://watch.example/" }];
    const theirs = await testDb.vaultItem.create({ data: { userId: other, kind: "SERIES", title: "Theirs", watchLinks } });
    for (const id of ["missing-id", theirs.id]) {
      await expect(run("set_vault_watch_link", u, { id, url: null })).rejects.toThrow("Vault item not found");
    }
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({ watchLinks });
  });

  it("refuses an invalid URL without changing the item", async () => {
    const u = await person();
    const watchLinks = [{ label: null, url: "https://watch.example/" }];
    const item = await testDb.vaultItem.create({ data: { userId: u, kind: "SERIES", title: "Series", watchLinks } });
    await expect(run("set_vault_watch_link", u, { id: item.id, url: "javascript:alert(1)" })).rejects.toThrow(/web address/);
    await expect(run("set_vault_watch_link", u, { id: item.id })).rejects.toThrow();
    expect(await testDb.vaultItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ watchLinks });
  });
});
