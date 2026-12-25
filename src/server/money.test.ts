import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { fromDbDate, toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { addBill, addExpense, addSubscription, listMoney, markBillUnpaid, payBill, removeBill, removeSubscription, restoreBill, restoreSubscription, skipBill, updateBill, updateSubscription } from "./money";
import { setReminders } from "./reminders";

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
    expect(await payBill(a, privateBill.id)).toMatchObject({ status: "already_paid" });
    expect((await testDb.bill.findUniqueOrThrow({ where: { id: privateBill.id } })).paidAt).toBeNull();
    expect(await testDb.transaction.count()).toBe(1);
  });

  it("payBill twice sequentially returns already_paid and creates one transaction", async () => {
    const userId = await person(), due = await bill(userId);
    expect(await payBill(userId, due.id)).toMatchObject({ status: "paid" });
    expect(await payBill(userId, due.id)).toMatchObject({ status: "already_paid" });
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
    expect((await listMoney(a, "2026-03")).subscriptions).toEqual([]);
    expect((await listMoney(b, "2026-03")).subscriptions).toHaveLength(1);
  });
});

describe("repeating bills", () => {
  const card = { name: "Card", category: "OTHER" as const, amountCents: 845000, dueDate: "2026-01-31", repeat: "MONTHLY" as const, amountVaries: true };
  const rent = { name: "Rent", category: "HOUSING" as const, amountCents: 900000, dueDate: "2026-03-05", repeat: "MONTHLY" as const };
  const bills = async (userId: string) => (await listMoney(userId, "2026-03")).bills;
  const unpaid = async (userId: string) => (await bills(userId)).filter((b) => !b.paidAt);

  it("paying creates the next bill from the due date, and the 31st comes back after February", async () => {
    const userId = await person(), { id } = await addBill(userId, card);
    const first = await payBill(userId, id, 910050);
    expect(first).toMatchObject({ status: "paid", nextDue: "2026-02-28" });
    expect(await unpaid(userId)).toMatchObject([{ id: first.nextId, amountCents: 910050, repeat: "MONTHLY", amountVaries: true, anchorDay: 31 }]);
    expect((await bills(userId)).find((b) => b.id === id)).toMatchObject({ amountCents: 845000, paidCents: 910050 });
    expect(await payBill(userId, first.nextId!, 910050)).toMatchObject({ nextDue: "2026-03-31" });
  });

  it("a bill with the same amount each time keeps it, even if a different amount was paid once", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    await payBill(userId, id, 950000);
    expect(await unpaid(userId)).toMatchObject([{ amountCents: 900000, dueDate: "2026-04-05" }]);
    expect((await testDb.transaction.findUniqueOrThrow({ where: { billId: id } })).amountCents).toBe(950000);
  });

  it("a one-time bill creates nothing, and a bad amount changes nothing", async () => {
    const userId = await person(), due = await bill(userId);
    for (const amount of [0, -5, 1.5, 2147483648]) await expect(payBill(userId, due.id, amount)).rejects.toThrow();
    expect(await unpaid(userId)).toHaveLength(1);
    expect(await payBill(userId, due.id)).toMatchObject({ status: "paid", nextId: null, nextDue: null });
    expect(await testDb.bill.count()).toBe(1);
  });

  it("ten payments at once make one expense and one next bill, with the reminders copied", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    await setReminders(userId, { target: { type: "BILL", id }, setting: { leads: [0, 1440], atMinutes: 600 }, dated: true });
    const results = await Promise.all(Array.from({ length: 10 }, () => payBill(userId, id)));
    expect(results.filter((r) => r.status === "paid")).toHaveLength(1);
    expect(await testDb.transaction.count()).toBe(1);
    const next = await unpaid(userId);
    expect(next).toHaveLength(1);
    const rules = await testDb.reminder.findMany({ where: { billId: next[0].id }, orderBy: { leadMinutes: "asc" } });
    expect(rules.map((r) => [r.userId, r.leadMinutes, r.atMinutes])).toEqual([[userId, 0, 600], [userId, 1440, 600]]);
  });

  it("marking unpaid takes back the expense and the next bill, and reopens only the task this payment finished", async () => {
    const userId = await person();
    const task = await testDb.task.create({ data: { userId, title: "Pay rent" } });
    const { id } = await addBill(userId, rent);
    await testDb.bill.update({ where: { id }, data: { taskId: task.id } });
    await payBill(userId, id);
    expect(await markBillUnpaid(userId, id)).toEqual({ status: "unpaid" });
    expect(await bills(userId)).toMatchObject([{ id, paidAt: null, paidCents: null }]);
    expect(await testDb.transaction.count()).toBe(0);
    expect(await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ doneAt: null, status: "NOT_STARTED" });
    expect(await markBillUnpaid(userId, id)).toEqual({ status: "not_paid" });

    await payBill(userId, id);
    const other = new Date("2026-03-01T00:00:00Z");
    await testDb.task.update({ where: { id: task.id }, data: { doneAt: other } });
    await markBillUnpaid(userId, id);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).doneAt).toEqual(other);
  });

  it("leaves a task alone that was already done before the bill was paid", async () => {
    const userId = await person(), doneAt = new Date("2026-01-01T00:00:00Z");
    const task = await testDb.task.create({ data: { userId, title: "Pay rent", doneAt, status: "DONE" } });
    const { id } = await addBill(userId, rent);
    await testDb.bill.update({ where: { id }, data: { taskId: task.id } });
    await payBill(userId, id);
    await markBillUnpaid(userId, id);
    expect(await testDb.task.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ doneAt, status: "DONE" });
  });

  it("refuses to mark an old payment unpaid once the next one is paid", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    const { nextId } = await payBill(userId, id);
    await payBill(userId, nextId!);
    const before = await bills(userId);
    expect(await markBillUnpaid(userId, id)).toEqual({ status: "newer_paid" });
    expect(await bills(userId)).toEqual(before);
    expect(await testDb.transaction.count()).toBe(2);
  });

  it("stop repeating, mark the earlier payment unpaid, then pay again: one next bill", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    const { nextId } = await payBill(userId, id);
    expect(await removeBill(userId, nextId!)).toBe(true);
    expect(await unpaid(userId)).toEqual([]);
    expect(await markBillUnpaid(userId, id)).toEqual({ status: "unpaid" });
    expect(await payBill(userId, id)).toMatchObject({ status: "paid", nextDue: "2026-04-05" });
    expect(await unpaid(userId)).toHaveLength(1);
  });

  it("skipping moves to the next date, and undoing a skip or an edit keeps the 31st", async () => {
    const userId = await person(), { id } = await addBill(userId, card);
    expect(await skipBill(userId, id)).toEqual({ status: "skipped", dueDate: "2026-02-28" });
    await updateBill(userId, id, { ...card, dueDate: "2026-02-28" });
    expect(await unpaid(userId)).toMatchObject([{ dueDate: "2026-02-28", anchorDay: 31 }]);
    await updateBill(userId, id, { ...card, dueDate: "2026-02-15" });
    expect(await unpaid(userId)).toMatchObject([{ anchorDay: 15 }]);
    await updateBill(userId, id, { ...card, dueDate: "2026-02-28" }, 31);
    expect(await skipBill(userId, id)).toEqual({ status: "skipped", dueDate: "2026-03-31" });
    expect(await testDb.transaction.count()).toBe(0);
    await updateBill(userId, id, { ...card, repeat: "NONE", amountVaries: true });
    expect(await unpaid(userId)).toMatchObject([{ repeat: "NONE", anchorDay: null, amountVaries: false }]);
    await expect(skipBill(userId, id)).rejects.toThrow();
  });

  it("a removed bill or subscription comes back with its reminders, and is gone for good a day later", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    const sub = await addSubscription(userId, { name: "Gym", amountCents: 100, renewsOn: "2026-03-20", interval: "MONTHLY" });
    await setReminders(userId, { target: { type: "BILL", id }, setting: { leads: [0], atMinutes: 540 }, dated: true });
    await removeBill(userId, id); await removeSubscription(userId, sub.id);
    expect(await listMoney(userId, "2026-03")).toMatchObject({ bills: [], subscriptions: [], monthlySubscriptionCents: 0 });
    expect(await payBill(userId, id)).toMatchObject({ status: "already_paid" });
    await expect(updateBill(userId, id, rent)).rejects.toThrow();
    await expect(setReminders(userId, { target: { type: "BILL", id }, setting: { leads: [], atMinutes: null }, dated: true })).rejects.toThrow();
    expect(await restoreBill(userId, id)).toBe(true);
    expect(await restoreSubscription(userId, sub.id)).toBe(true);
    expect(await unpaid(userId)).toHaveLength(1);
    expect(await testDb.reminder.count({ where: { billId: id } })).toBe(1);

    await removeBill(userId, id);
    vi.setSystemTime(new Date("2026-03-11T06:30:00Z"));
    await removeSubscription(userId, sub.id);
    expect(await testDb.bill.count()).toBe(0);
    expect(await testDb.subscription.count()).toBe(1);
  });

  it("edits a subscription", async () => {
    const userId = await person();
    const { id } = await addSubscription(userId, { name: "Gym", amountCents: 100, renewsOn: "2026-03-20", interval: "MONTHLY" });
    await updateSubscription(userId, id, { name: "Gym plus", amountCents: 250, renewsOn: "2026-03-21", interval: "YEARLY" });
    expect((await listMoney(userId, "2026-03")).subscriptions).toMatchObject([{ id, name: "Gym plus", amountCents: 250, renewsOn: "2026-03-21", interval: "YEARLY" }]);
  });

  it("nobody can change another person's bills or subscriptions", async () => {
    const a = await person(), b = await person(), { id } = await addBill(b, rent);
    const sub = await addSubscription(b, { name: "Gym", amountCents: 100, renewsOn: "2026-03-20", interval: "MONTHLY" });
    await expect(updateBill(a, id, { ...rent, name: "Mine" })).rejects.toThrow();
    await expect(updateSubscription(a, sub.id, { name: "Mine", amountCents: 1, renewsOn: "2026-03-20", interval: "MONTHLY" })).rejects.toThrow();
    await expect(skipBill(a, id)).rejects.toThrow();
    expect(await removeBill(a, id)).toBe(false);
    await removeBill(b, id); await removeSubscription(b, sub.id);
    expect(await restoreBill(a, id)).toBe(false);
    expect(await restoreSubscription(a, sub.id)).toBe(false);
    await restoreBill(b, id); await payBill(b, id);
    expect(await markBillUnpaid(a, id)).toEqual({ status: "not_paid" });
    expect(await testDb.transaction.count({ where: { userId: b } })).toBe(1);
  });

  it("keeps a next bill the person changed: marking unpaid is refused until they remove it", async () => {
    const userId = await person();
    const changes: ((id: string) => Promise<unknown>)[] = [
      (id) => updateBill(userId, id, { ...rent, dueDate: "2026-04-05", amountCents: 950000 }),
      (id) => skipBill(userId, id),
      (id) => setReminders(userId, { target: { type: "BILL", id }, setting: { leads: [1440], atMinutes: 600 }, dated: true }),
    ];
    for (const change of changes) {
      const { id } = await addBill(userId, rent);
      const { nextId } = await payBill(userId, id);
      await change(nextId!);
      expect(await markBillUnpaid(userId, id)).toEqual({ status: "next_changed" });
      expect(await testDb.bill.count({ where: { id: { in: [id, nextId!] } } })).toBe(2);
      expect(await testDb.transaction.count({ where: { billId: id } })).toBe(1);
      await removeBill(userId, nextId!);
      expect(await markBillUnpaid(userId, id)).toEqual({ status: "unpaid" });
      await removeBill(userId, id);
    }
  });

  it("an edit that was undone does not count as a change", async () => {
    const userId = await person(), { id } = await addBill(userId, card);
    const { nextId } = await payBill(userId, id, 910050);
    await updateBill(userId, nextId!, { ...card, name: "Visa", dueDate: "2026-02-28" });
    await updateBill(userId, nextId!, { ...card, amountCents: 910050, dueDate: "2026-02-28" }, 31);
    expect(await markBillUnpaid(userId, id)).toEqual({ status: "unpaid" });
  });

  it("an old Undo leaves a newer payment alone", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    const first = await payBill(userId, id);
    await markBillUnpaid(userId, id, first.paymentId!);
    const second = await payBill(userId, id, 910000);
    expect(await markBillUnpaid(userId, id, first.paymentId!)).toEqual({ status: "paid_again" });
    expect(await testDb.transaction.findMany()).toMatchObject([{ id: second.paymentId, amountCents: 910000 }]);
    expect((await bills(userId)).find((b) => b.id === id)).toMatchObject({ paymentId: second.paymentId });
    expect(await markBillUnpaid(userId, id, second.paymentId!)).toEqual({ status: "unpaid" });
  });

  it("pays or skips only the due date the person saw", async () => {
    const userId = await person(), { id } = await addBill(userId, rent);
    expect(await skipBill(userId, id, "2026-03-05")).toEqual({ status: "skipped", dueDate: "2026-04-05" });
    expect(await skipBill(userId, id, "2026-03-05")).toEqual({ status: "changed", dueDate: "2026-04-05" });
    expect(await payBill(userId, id, undefined, "2026-03-05")).toMatchObject({ status: "changed", nextId: null });
    expect(await unpaid(userId)).toMatchObject([{ id, dueDate: "2026-04-05" }]);
    expect(await testDb.transaction.count()).toBe(0);
    const both = await Promise.all([skipBill(userId, id, "2026-04-05"), skipBill(userId, id, "2026-04-05")]);
    expect(both.map((x) => x.status).sort()).toEqual(["changed", "skipped"]);
    expect(await payBill(userId, id, undefined, "2026-05-05")).toMatchObject({ status: "paid", nextDue: "2026-06-05" });
  });

  it("never pays a bill whose amount changes without being told the amount", async () => {
    const userId = await person(), { id } = await addBill(userId, card);
    expect(await payBill(userId, id)).toMatchObject({ status: "needs_amount", nextId: null });
    expect(await unpaid(userId)).toHaveLength(1);
    expect(await testDb.transaction.count()).toBe(0);
  });
});
