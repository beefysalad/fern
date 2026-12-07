import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { ackReminder, listReminders, readAllReminders, setReminders } from "./reminders";

async function person() {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone: "UTC" } });
  return user.id;
}
const bill = (userId: string) => testDb.bill.create({ data: { userId, name: "Rent", category: "HOUSING", amountCents: 900000, dueDate: toDbDate("2026-12-12") } });
const task = (userId: string) => testDb.task.create({ data: { userId, title: "Call mom", dueDate: toDbDate("2026-12-10"), dueTime: 1080 } });
beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
});

describe("reminders", () => {
  it("saves a setting as one rule per lead and lists it back", async () => {
    const userId = await person(), due = await bill(userId);
    expect(await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [1440, 0], atMinutes: 540 }, dated: true })).toEqual({ count: 2 });
    const { rules } = await listReminders(userId);
    expect(rules.map((r) => ({ type: r.type, targetId: r.targetId, leadMinutes: r.leadMinutes, atMinutes: r.atMinutes }))).toEqual([
      { type: "BILL", targetId: due.id, leadMinutes: 0, atMinutes: 540 },
      { type: "BILL", targetId: due.id, leadMinutes: 1440, atMinutes: 540 },
    ]);
  });

  it("replaces earlier reminders, and an empty setting turns them off", async () => {
    const userId = await person(), item = await task(userId);
    const target = { type: "TASK" as const, id: item.id };
    await setReminders(userId, { target, setting: { leads: [0, 10], atMinutes: null }, dated: false });
    await setReminders(userId, { target, setting: { leads: [60], atMinutes: 540 }, dated: false });
    expect((await listReminders(userId)).rules).toMatchObject([{ leadMinutes: 60, atMinutes: null }]);
    await setReminders(userId, { target, setting: { leads: [], atMinutes: null }, dated: false });
    expect((await listReminders(userId)).rules).toEqual([]);
  });

  it("keeps a reminder's read state when an edit leaves its lead alone, and drops it when the lead goes", async () => {
    const userId = await person(), due = await bill(userId);
    const target = { type: "BILL" as const, id: due.id };
    await setReminders(userId, { target, setting: { leads: [0, 1440], atMinutes: 540 }, dated: true });
    const { rules } = await listReminders(userId);
    const day = rules.find((r) => r.leadMinutes === 0)!, before = rules.find((r) => r.leadMinutes === 1440)!;
    await ackReminder(userId, { ruleId: day.id, occurrenceOn: "2026-12-12", action: "dismiss" });
    await setReminders(userId, { target, setting: { leads: [0], atMinutes: 600 }, dated: true });
    const after = await listReminders(userId);
    expect(after.rules).toEqual([{ id: day.id, type: "BILL", targetId: due.id, leadMinutes: 0, atMinutes: 600 }]);
    expect(after.acks).toMatchObject([{ reminderId: day.id, dismissed: true }]);
    expect(after.rules.some((r) => r.id === before.id)).toBe(false);
  });

  it("does not create duplicates when the same save runs twice at once", async () => {
    const userId = await person(), item = await task(userId);
    const save = () => setReminders(userId, { target: { type: "TASK", id: item.id }, setting: { leads: [0, 10], atMinutes: null }, dated: false });
    await Promise.all([save(), save(), save()]);
    expect(await testDb.reminder.count({ where: { taskId: item.id } })).toBe(2);
    await expect(testDb.reminder.create({ data: { userId, taskId: item.id, leadMinutes: 10 } })).rejects.toThrow();
  });

  it("clears acknowledgements older than a month when a new one is saved", async () => {
    const userId = await person(), due = await bill(userId);
    await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    const [rule] = (await listReminders(userId)).rules;
    await testDb.reminderAck.create({ data: { reminderId: rule.id, occurrenceOn: toDbDate("2026-10-01"), readAt: new Date() } });
    await ackReminder(userId, { ruleId: rule.id, occurrenceOn: "2026-12-12", action: "read" });
    expect(await testDb.reminderAck.count()).toBe(1);
  });

  it("never lets one person remind on, read or change another person's items", async () => {
    const a = await person(), b = await person();
    const theirs = await bill(b);
    await expect(setReminders(a, { target: { type: "BILL", id: theirs.id }, setting: { leads: [0], atMinutes: 540 }, dated: true })).rejects.toThrow("Not found");
    await setReminders(b, { target: { type: "BILL", id: theirs.id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    const [rule] = (await listReminders(b)).rules;
    expect((await listReminders(a)).rules).toEqual([]);
    await expect(ackReminder(a, { ruleId: rule.id, occurrenceOn: "2026-12-12", action: "dismiss" })).rejects.toThrow("Not found");
    expect(await readAllReminders(a, [{ ruleId: rule.id, occurrenceOn: "2026-12-12" }])).toEqual({ count: 0 });
    expect(await testDb.reminderAck.count()).toBe(0);
  });

  it("removes reminders when the item is deleted", async () => {
    const userId = await person(), due = await bill(userId);
    await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    await testDb.bill.delete({ where: { id: due.id } });
    expect(await testDb.reminder.count()).toBe(0);
  });

  it("records read, snooze and dismiss on one occurrence, and a snooze clears read", async () => {
    const userId = await person(), due = await bill(userId);
    await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    const [rule] = (await listReminders(userId)).rules;
    const ack = (action: "read" | "dismiss" | "snooze", snoozedUntil?: number) => ackReminder(userId, { ruleId: rule.id, occurrenceOn: "2026-12-12", action, snoozedUntil });
    await ack("read");
    expect((await listReminders(userId)).acks).toEqual([{ reminderId: rule.id, occurrenceOn: "2026-12-12", read: true, dismissed: false, snoozedUntil: null }]);
    await ack("snooze", 29_950_000);
    expect((await listReminders(userId)).acks[0]).toMatchObject({ read: false, dismissed: false, snoozedUntil: 29_950_000 });
    await ack("dismiss");
    expect((await listReminders(userId)).acks[0]).toMatchObject({ read: true, dismissed: true });
    expect(await testDb.reminderAck.count()).toBe(1);
  });

  it("marks several reminders read at once", async () => {
    const userId = await person(), due = await bill(userId);
    await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [0, 1440], atMinutes: 540 }, dated: true });
    const { rules } = await listReminders(userId);
    expect(await readAllReminders(userId, rules.map((r) => ({ ruleId: r.id, occurrenceOn: "2026-12-12" })))).toEqual({ count: 2 });
    expect((await listReminders(userId)).acks.every((a) => a.read)).toBe(true);
  });

  it("rejects bad input and enforces one target per reminder in the database", async () => {
    const userId = await person(), due = await bill(userId), item = await task(userId);
    await expect(setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [-1], atMinutes: null }, dated: true })).rejects.toThrow();
    await expect(testDb.reminder.create({ data: { userId, billId: due.id, taskId: item.id } })).rejects.toThrow();
    await expect(testDb.reminder.create({ data: { userId } })).rejects.toThrow();
  });

  it("forgets old acknowledgements", async () => {
    const userId = await person(), due = await bill(userId);
    await setReminders(userId, { target: { type: "BILL", id: due.id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    const [rule] = (await listReminders(userId)).rules;
    await ackReminder(userId, { ruleId: rule.id, occurrenceOn: "2026-11-01", action: "read" });
    expect((await listReminders(userId)).acks).toEqual([]);
  });
});
