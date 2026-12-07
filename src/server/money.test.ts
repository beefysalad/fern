import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { fromDbDate, toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { addBill, addExpense, addSubscription, listMoney, payBill, removeBill, removeSubscription } from "./money";

async function person() {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone: "America/Los_Angeles", monthlyBudgetCents: 50000 } });
  return user.id;
}
async function bill(userId: string, taskId?: string) {
  return testDb.bill.create({ data: { userId, name: "Power", category: "HOUSING", amountCents: 8420, dueDate: toDbDate("2026-03-08"), taskId } });
}
beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-09T06:30:00Z")); // March 8 in LA.
});
afterEach(() => vi.useRealTimers());

describe("money", () => {
  it("user A cannot read or pay user B's bills or modify their spending", async () => {
    const a = await person(), b = await person();
    const privateBill = await bill(b);
    await addExpense(b, { name: "Private", category: "OTHER", amountCents: 100, occurredOn: "2026-03-08" });
    const overview = await listMoney(a, "2026-03");
    expect(overview.transactions).toEqual([]);
    expect(overview.bills).toEqual([]);
    expect(overview.subscriptions).toEqual([]);
    expect(await payBill(a, privateBill.id)).toEqual({ status: "already_paid" });
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: privateBill.id } })).paidAt).toBeNull();
    expect(await testDb.transaction.count()).toBe(1);
  });

  it("payBill twice sequentially returns already_paid and creates one transaction", async () => {
    const userId = await person(), due = await bill(userId);
    expect(await payBill(userId, due.id)).toEqual({ status: "paid" });
    expect(await payBill(userId, due.id)).toEqual({ status: "already_paid" });
    expect(await testDb.transaction.count({ where: { userId, billId: due.id } })).toBe(1);
  });

  it("ten concurrent payBill calls create exactly one transaction", async () => {
    const userId = await person(), due = await bill(userId);
    const results = await Promise.all(Array.from({ length: 10 }, () => payBill(userId, due.id)));
    expect(results.filter((r) => r.status === "paid")).toHaveLength(1);
    expect(results.filter((r) => r.status === "already_paid")).toHaveLength(9);
    expect(await testDb.transaction.count({ where: { userId, billId: due.id } })).toBe(1);
  });

  it("the linked task is completed and payment is dated in the user's time zone", async () => {
    const userId = await person();
    const task = await testDb.task.create({ data: { userId, title: "Pay power" } });
    const due = await bill(userId, task.id);
    await payBill(userId, due.id);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).doneAt?.toISOString()).toBe("2026-03-09T06:30:00.000Z");
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).status).toBe("DONE");
    const expense = await testDb.transaction.findUniqueOrThrow({ where: { billId: due.id } });
    expect(expense).toMatchObject({ userId, amountCents: 8420, category: "HOUSING" });
    expect(fromDbDate(expense.occurredOn)).toBe("2026-03-08");
  });

  it("never completes another user's mislinked task", async () => {
    const a = await person(), b = await person();
    const task = await testDb.task.create({ data: { userId: b, title: "Private" } });
    const due = await bill(a, task.id);
    await payBill(a, due.id);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).doneAt).toBeNull();
  });

  it("month spend by category uses the user's month boundaries", async () => {
    const userId = await person();
    for (const [occurredOn, amountCents] of [["2026-02-28", 900], ["2026-03-01", 101], ["2026-03-31", 202], ["2026-04-01", 900]] as const) {
      await addExpense(userId, { name: "Food", category: "FOOD", amountCents, occurredOn });
    }
    const overview = await listMoney(userId, "2026-03");
    expect(overview.spentCents).toBe(303);
    expect(overview.byCategory.FOOD).toBe(303);
    expect(overview.transactions.map((t) => t.occurredOn)).toEqual(["2026-03-31", "2026-03-01"]);
    expect(overview.today).toBe("2026-03-08");
  });

  it("rejects zero, fractional or oversized cents and invalid dates/categories", async () => {
    const userId = await person();
    const input = { name: "Coffee", category: "FOOD" as const, amountCents: 450, occurredOn: "2026-03-08" };
    for (const amountCents of [0, -1, 1.1, 2147483648, NaN]) {
      await expect(addExpense(userId, { ...input, amountCents })).rejects.toThrow();
    }
    await expect(addExpense(userId, { ...input, occurredOn: "2026-02-30" })).rejects.toThrow();
    await expect(addExpense(userId, { ...input, category: "INVALID" as never })).rejects.toThrow();
    await expect(listMoney(userId, "2026-13")).rejects.toThrow();
    expect(await testDb.transaction.count()).toBe(0);
  });

  it("payment rolls back the claim if creating its transaction fails", async () => {
    const userId = await person(), due = await bill(userId);
    await testDb.transaction.create({ data: { userId, name: "Existing", category: "HOUSING", amountCents: 8420, occurredOn: toDbDate("2026-03-08"), billId: due.id } });
    await expect(payBill(userId, due.id)).rejects.toThrow();
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: due.id } })).paidAt).toBeNull();
    expect(await testDb.transaction.count()).toBe(1);
  });

  it("lists only owned bills/subscriptions, serializes dates and normalizes yearly subscription totals", async () => {
    const a = await person(), b = await person();
    await bill(a); await bill(b);
    for (const userId of [a, b]) {
      await testDb.subscription.create({ data: { userId, name: "Annual", amountCents: 12000, interval: "YEARLY", renewsOn: toDbDate("2026-03-30") } });
    }
    const overview = await listMoney(a, "2026-03");
    expect(overview.bills).toHaveLength(1);
    expect(overview.subscriptions).toHaveLength(1);
    expect(overview.monthlySubscriptionCents).toBe(1000);
    expect(overview.bills[0].dueDate).toBe("2026-03-08");
    expect(overview.subscriptions[0].renewsOn).toBe("2026-03-30");
    expect(JSON.parse(JSON.stringify(overview))).toEqual(overview);
  });

  it("adds bills and subscriptions for the caller, validating input", async () => {
    const userId = await person();
    await addBill(userId, { name: "Rent", category: "HOUSING", amountCents: 900000, dueDate: "2026-03-12" });
    await addSubscription(userId, { name: "Spotify", amountCents: 14900, renewsOn: "2026-03-20", interval: "MONTHLY" });
    const overview = await listMoney(userId, "2026-03");
    expect(overview.bills).toMatchObject([{ name: "Rent", amountCents: 900000, dueDate: "2026-03-12", paidAt: null }]);
    expect(overview.subscriptions).toMatchObject([{ name: "Spotify", amountCents: 14900, renewsOn: "2026-03-20", interval: "MONTHLY" }]);
    await expect(addBill(userId, { name: " ", category: "HOUSING", amountCents: 100, dueDate: "2026-03-12" })).rejects.toThrow();
    await expect(addBill(userId, { name: "Rent", category: "HOUSING", amountCents: 0, dueDate: "2026-03-12" })).rejects.toThrow();
    await expect(addBill(userId, { name: "Rent", category: "HOUSING", amountCents: 100, dueDate: "2026-02-30" })).rejects.toThrow();
    await expect(addSubscription(userId, { name: "X", amountCents: 100, renewsOn: "2026-03-20", interval: "WEEKLY" as never })).rejects.toThrow();
    expect(await testDb.bill.count()).toBe(1);
    expect(await testDb.subscription.count()).toBe(1);
  });

  it("removing a bill or subscription only works on your own", async () => {
    const a = await person(), b = await person();
    const theirBill = await bill(b);
    const theirSub = await addSubscription(b, { name: "Gym", amountCents: 100, renewsOn: "2026-03-20", interval: "YEARLY" });
    expect(await removeBill(a, theirBill.id)).toBe(false);
    expect(await removeSubscription(a, theirSub.id)).toBe(false);
    expect(await testDb.bill.count()).toBe(1);
    const mine = await addSubscription(a, { name: "Mine", amountCents: 100, renewsOn: "2026-03-20", interval: "YEARLY" });
    expect(await removeSubscription(a, mine.id)).toBe(true);
    expect(await testDb.subscription.count()).toBe(1);
  });
});
