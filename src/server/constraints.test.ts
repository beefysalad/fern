import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const day = new Date("2026-12-07T00:00:00.000Z");
const start = new Date("2026-12-07T09:00:00.000Z");
const end = new Date("2026-12-07T10:00:00.000Z");

describe("application database constraints", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("rejects dueTime without dueDate", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.task.create({ data: { userId, title: "Task", dueTime: 540 } })).rejects.toThrow(/constraint/i);
  });

  it("rejects dueTime 1440", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.task.create({ data: { userId, title: "Task", dueDate: day, dueTime: 1440 } })).rejects.toThrow(/constraint/i);
  });

  it("rejects dueTime -1", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.task.create({ data: { userId, title: "Task", dueDate: day, dueTime: -1 } })).rejects.toThrow(/constraint/i);
  });

  it("rejects event with startsAt >= endsAt", async () => {
    const { id: userId } = await makeUser();
    for (const endsAt of [start, new Date(start.getTime() - 1)]) {
      await expect(testDb.event.create({ data: { userId, title: "Event", kind: "MEETING", startsAt: start, endsAt } })).rejects.toThrow(/constraint/i);
    }
  });

  it("rejects transaction with amountCents 0", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.transaction.create({ data: { userId, name: "Expense", category: "OTHER", amountCents: 0, occurredOn: day } })).rejects.toThrow(/constraint/i);
  });

  it("rejects Bill with amountCents 0", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.bill.create({ data: { userId, name: "Bill", category: "OTHER", amountCents: 0, dueDate: day } })).rejects.toThrow(/constraint/i);
  });

  it("rejects a repeating bill without a day of the month, a day out of range, and two bills after the same one", async () => {
    const { id: userId } = await makeUser();
    const data = { userId, name: "Card", category: "OTHER" as const, amountCents: 100, dueDate: day };
    await expect(testDb.bill.create({ data: { ...data, repeat: "MONTHLY" } })).rejects.toThrow(/constraint/i);
    await expect(testDb.bill.create({ data: { ...data, repeat: "MONTHLY", anchorDay: 32 } })).rejects.toThrow(/constraint/i);
    const first = await testDb.bill.create({ data: { ...data, repeat: "MONTHLY", anchorDay: 7 } });
    await testDb.bill.create({ data: { ...data, repeat: "MONTHLY", anchorDay: 7, previousId: first.id } });
    await expect(testDb.bill.create({ data: { ...data, repeat: "MONTHLY", anchorDay: 7, previousId: first.id } })).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects Subscription with amountCents 0", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.subscription.create({ data: { userId, name: "Subscription", amountCents: 0, renewsOn: day, interval: "MONTHLY" } })).rejects.toThrow(/constraint/i);
  });

  it("rejects negative monthlyBudgetCents", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.preference.create({ data: { userId, monthlyBudgetCents: -1 } })).rejects.toThrow(/constraint/i);
  });

  it("rejects a second HabitLog for the same habit and date", async () => {
    const { id: userId } = await makeUser();
    const habit = await testDb.habit.create({ data: { userId, name: "Read", position: 0 } });
    const data = { userId, habitId: habit.id, date: day };
    await testDb.habitLog.create({ data });
    await expect(testDb.habitLog.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects a second Transaction with the same billId", async () => {
    const { id: userId } = await makeUser();
    const bill = await testDb.bill.create({ data: { userId, name: "Bill", category: "OTHER", amountCents: 100, dueDate: day } });
    const data = { userId, billId: bill.id, name: "Payment", category: "OTHER" as const, amountCents: 100, occurredOn: day };
    await testDb.transaction.create({ data });
    await expect(testDb.transaction.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects a second Preference for the same user", async () => {
    const { id: userId } = await makeUser();
    await testDb.preference.create({ data: { userId } });
    await expect(testDb.preference.create({ data: { userId } })).rejects.toMatchObject({ code: "P2002" });
  });

  it("deleting a user removes all of their rows", async () => {
    const { id: userId } = await makeUser();
    const list = await testDb.list.create({ data: { userId, name: "Work", color: "#2383e2" } });
    const task = await testDb.task.create({ data: { userId, title: "Task", listId: list.id } });
    await testDb.event.create({ data: { userId, title: "Event", kind: "FOCUS", startsAt: start, endsAt: end, taskId: task.id } });
    const habit = await testDb.habit.create({ data: { userId, name: "Read", position: 0 } });
    await testDb.habitLog.create({ data: { userId, habitId: habit.id, date: day } });
    const bill = await testDb.bill.create({ data: { userId, name: "Bill", category: "OTHER", amountCents: 100, dueDate: day, taskId: task.id } });
    await testDb.transaction.create({ data: { userId, name: "Payment", category: "OTHER", amountCents: 100, occurredOn: day, billId: bill.id } });
    await testDb.subscription.create({ data: { userId, name: "Subscription", amountCents: 100, renewsOn: day, interval: "YEARLY" } });
    await testDb.preference.create({ data: { userId } });

    await testDb.user.delete({ where: { id: userId } });

    const counts = await Promise.all([
      testDb.user.count(), testDb.list.count(), testDb.task.count(),
      testDb.event.count(), testDb.habit.count(), testDb.habitLog.count(),
      testDb.transaction.count(), testDb.bill.count(), testDb.subscription.count(),
      testDb.preference.count(),
    ]);
    expect(counts).toEqual(Array(10).fill(0));
  });

  it("deleting a list nulls Task.listId", async () => {
    const { id: userId } = await makeUser();
    const list = await testDb.list.create({ data: { userId, name: "Work", color: "#2383e2" } });
    const task = await testDb.task.create({ data: { userId, title: "Task", listId: list.id } });
    await testDb.list.delete({ where: { id: list.id } });
    expect(await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ userId, listId: null });
  });

  it("deleting a task nulls Event.taskId and Bill.taskId", async () => {
    const { id: userId } = await makeUser();
    const task = await testDb.task.create({ data: { userId, title: "Task" } });
    const event = await testDb.event.create({ data: { userId, title: "Event", kind: "PERSONAL", startsAt: start, endsAt: end, taskId: task.id } });
    const bill = await testDb.bill.create({ data: { userId, name: "Bill", category: "OTHER", amountCents: 100, dueDate: day, taskId: task.id } });
    await testDb.task.delete({ where: { id: task.id } });
    expect(await testDb.event.findUniqueOrThrow({ where: { id: event.id } })).toMatchObject({ userId, taskId: null });
    expect(await testDb.bill.findUniqueOrThrow({ where: { id: bill.id } })).toMatchObject({ userId, taskId: null });
  });

  it("rejects a List color that is not a six-digit hex color", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.list.create({ data: { userId, name: "Work", color: "red" } })).rejects.toThrow(/constraint/i);
  });

  it("accepts valid dueTime boundaries and preference defaults", async () => {
    const { id: userId } = await makeUser();
    for (const dueTime of [0, 1439]) {
      await testDb.task.create({ data: { userId, title: "Task", dueDate: day, dueTime } });
    }
    const preference = await testDb.preference.create({ data: { userId } });
    expect(preference).toMatchObject({ timeZone: "UTC", theme: "SYSTEM", monthlyBudgetCents: 0, widgetOrder: ["focus", "schedule", "pages", "reminders", "habits", "money"] });
  });

  describe("calendar connections", () => {
    const base = { title: "Event", kind: "MEETING" as const, startsAt: start, endsAt: end };

    it("allows one connection per user and provider", async () => {
      const { id: userId } = await makeUser();
      await testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } });
      await expect(testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } })).rejects.toThrow(/unique/i);
      await expect(testDb.calendarConnection.create({ data: { userId, provider: "OUTLOOK" } })).resolves.toBeTruthy();
    });

    it("rejects two events with the same connection and external id", async () => {
      const { id: userId } = await makeUser();
      const c = await testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } });
      await testDb.event.create({ data: { userId, ...base, connectionId: c.id, externalId: "g1" } });
      await expect(testDb.event.create({ data: { userId, ...base, connectionId: c.id, externalId: "g1" } })).rejects.toThrow(/unique/i);
    });

    it("keeps events, unlinked, when the connection is deleted", async () => {
      const { id: userId } = await makeUser();
      const c = await testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } });
      const e = await testDb.event.create({ data: { userId, ...base, connectionId: c.id, externalId: "g1" } });
      await testDb.calendarConnection.delete({ where: { id: c.id } });
      expect(await testDb.event.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ connectionId: null });
    });

    it("removes connections when the user is deleted", async () => {
      const { id: userId } = await makeUser();
      await testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } });
      await testDb.user.delete({ where: { id: userId } });
      expect(await testDb.calendarConnection.count()).toBe(0);
    });

    it("defaults to the primary calendar, an active status and writable events", async () => {
      const { id: userId } = await makeUser();
      const c = await testDb.calendarConnection.create({ data: { userId, provider: "GOOGLE" } });
      expect(c).toMatchObject({ calendarId: "primary", status: "ACTIVE", syncToken: null, lastSyncedAt: null, lastError: null, failureCount: 0 });
      expect(await testDb.event.create({ data: { userId, ...base } })).toMatchObject({ readOnly: false, connectionId: null, externalId: null });
    });
  });

  it("rejects bad page rows: long title, negative position, revision 0, half-set trash fields", async () => {
    const { id: userId } = await makeUser();
    const bad = [{ title: "x".repeat(201) }, { position: -1 }, { revision: 0 }, { deletedAt: day }, { trashRootId: "x" }];
    for (const data of bad) await expect(testDb.page.create({ data: { userId, ...data } })).rejects.toThrow(/constraint/i);
    await expect(testDb.page.create({ data: { userId, title: "ok", deletedAt: day, trashRootId: "self" } })).resolves.toBeTruthy();
  });

  const passwordItem = (userId: string, ciphertext: string) => ({ id: crypto.randomUUID(), userId, keyEpoch: 1, revision: 1, iv: "iv", ciphertext });

  it("deleting a user removes their password vault and items", async () => {
    const { id: userId } = await makeUser();
    await testDb.passwordVault.create({
      data: {
        userId, vaultId: crypto.randomUUID(), formatVersion: 1, keyEpoch: 1, revision: 1, iterations: 600_000,
        masterSalt: "salt", recoverySalt: "salt", masterIv: "iv", masterData: "data", recoveryIv: "iv", recoveryData: "data", proofHash: "hash",
      },
    });
    await testDb.passwordItem.create({ data: passwordItem(userId, "data") });

    await testDb.user.delete({ where: { id: userId } });

    expect(await testDb.passwordVault.count()).toBe(0);
    expect(await testDb.passwordItem.count()).toBe(0);
  });

  it("rejects an oversized password ciphertext", async () => {
    const { id: userId } = await makeUser();
    await expect(testDb.passwordItem.create({ data: passwordItem(userId, "x".repeat(1401)) })).rejects.toThrow(/constraint/i);
    await expect(testDb.passwordItem.create({ data: passwordItem(userId, "x".repeat(1400)) })).resolves.toBeTruthy();
  });
});

describe("sleep constraints", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  const asleepAt = new Date("2026-12-07T15:00:00.000Z");
  const night = (userId: string, awakeAt: Date, wakeOn = day) => testDb.sleepNight.create({ data: { userId, wakeOn, asleepAt, awakeAt } });

  it("rejects a night that ends before it starts, or lasts over 16 hours", async () => {
    const { id: userId } = await makeUser();
    await expect(night(userId, asleepAt)).rejects.toThrow(/constraint/i);
    await expect(night(userId, new Date(asleepAt.getTime() - 60_000))).rejects.toThrow(/constraint/i);
    await expect(night(userId, new Date(asleepAt.getTime() + (16 * 60 + 1) * 60_000))).rejects.toThrow(/constraint/i);
    await expect(night(userId, new Date(asleepAt.getTime() + 16 * 3_600_000))).resolves.toBeTruthy();
  });

  it("keeps one night per wake day", async () => {
    const { id: userId } = await makeUser();
    await night(userId, new Date(asleepAt.getTime() + 8 * 3_600_000));
    await expect(night(userId, new Date(asleepAt.getTime() + 7 * 3_600_000))).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects sleep need outside 4 to 12 hours and a wake time outside the day", async () => {
    for (const data of [{ sleepNeedMinutes: 239 }, { sleepNeedMinutes: 721 }, { wakeMinutes: -1 }, { wakeMinutes: 1440 }]) {
      const { id: userId } = await makeUser();
      await expect(testDb.preference.create({ data: { userId, ...data } })).rejects.toThrow(/constraint/i);
    }
    const { id: userId } = await makeUser();
    await expect(testDb.preference.create({ data: { userId, sleepNeedMinutes: 480, wakeMinutes: 420 } })).resolves.toBeTruthy();
  });
});

describe("flow constraints", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  const startedAt = new Date("2026-12-08T15:00:00.000Z");
  const session = (userId: string, data: Record<string, unknown> = {}) =>
    testDb.flowSession.create({ data: { userId, focusMinutes: 25, breakMinutes: 5, startedAt, ...data } });

  it("rejects lengths out of range and an end before the start", async () => {
    const { id: userId } = await makeUser();
    for (const data of [{ focusMinutes: 0 }, { focusMinutes: 181 }, { breakMinutes: 61 }, { pausedMs: -1 }, { endedAt: new Date(startedAt.getTime() - 1), minutes: 5 }, { endedAt: startedAt, minutes: 0 }]) {
      await expect(session(userId, data)).rejects.toThrow(/constraint/i);
    }
    await expect(session(userId, { endedAt: new Date(startedAt.getTime() + 25 * 60_000), minutes: 25 })).resolves.toBeTruthy();
  });

  it("allows one open session per person", async () => {
    const { id: a } = await makeUser();
    const { id: b } = await makeUser();
    await session(a);
    await expect(session(a)).rejects.toMatchObject({ code: "P2002" });
    await expect(session(b)).resolves.toBeTruthy();
    await expect(session(a, { endedAt: new Date(startedAt.getTime() + 60_000), minutes: 1 })).resolves.toBeTruthy();
  });

  it("rejects a daily goal outside 1 to 12, and presets out of range", async () => {
    for (const data of [{ flowDailyGoal: 0 }, { flowDailyGoal: 13 }, { flowFocusMinutes: 0 }, { flowBreakMinutes: 61 }]) {
      const { id: userId } = await makeUser();
      await expect(testDb.preference.create({ data: { userId, ...data } })).rejects.toThrow(/constraint/i);
    }
    const { id: userId } = await makeUser();
    await expect(testDb.preference.create({ data: { userId, flowDailyGoal: 4 } })).resolves.toMatchObject({ flowFocusMinutes: 25, flowBreakMinutes: 5 });
  });
});

describe("api token constraints", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("only allows the five areas, and deleting a token removes its calls", async () => {
    const { id: userId } = await makeUser();
    const token = (areas: string[], tokenHash: string) => testDb.apiToken.create({ data: { userId, name: "t", tokenHash, prefix: "fern_abc", canWrite: false, areas } });
    await expect(token(["sleep", "nope"], "h1")).rejects.toThrow(/constraint/i);
    const ok = await token(["sleep", "money", "vault", "pages", "projects"], "h2");
    await testDb.mcpCall.create({ data: { tokenId: ok.id, tool: "x" } });
    expect((await testDb.mcpCall.findFirstOrThrow()).ok).toBe(false);
    await testDb.apiToken.delete({ where: { id: ok.id } });
    expect(await testDb.mcpCall.count()).toBe(0);
  });

  it("refuses to pay a repeating bill without its next one, as a server from before repeating bills would", async () => {
    const user = await makeUser();
    const bill = await testDb.bill.create({ data: { userId: user.id, name: "Rent", category: "HOUSING", amountCents: 100, dueDate: new Date("2026-01-31"), repeat: "MONTHLY", anchorDay: 31 } });
    await expect(testDb.bill.updateMany({ where: { id: bill.id, paidAt: null }, data: { paidAt: new Date() } })).rejects.toThrow();
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: bill.id } })).paidAt).toBeNull();
    await testDb.bill.update({ where: { id: bill.id }, data: { repeat: "NONE", paidAt: new Date() } });
  });
});
