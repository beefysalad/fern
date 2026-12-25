import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { fromDbDate, monthRange, toDbDate, todayIn } from "@/lib/fern/dates";
import { anchorDaySchema, billSchema, expenseCategories, expenseSchema, paidAmountSchema, subscriptionSchema, type BillInput, type ExpenseInput, type ExpenseCategory, type SubscriptionInput } from "@/lib/fern/money-input";
import { nextDue } from "@/lib/fern/money-ui";
import { getPreferences } from "./preferences";

export async function listMoney(userId: string, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Invalid month");
  const { start, end } = monthRange(`${month}-01`);
  const preferences = await getPreferences(userId);
  const [transactions, bills, subscriptions] = await Promise.all([
    db.transaction.findMany({ where: { userId, occurredOn: { gte: toDbDate(start), lt: toDbDate(end) } }, orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "asc" }] }),
    db.bill.findMany({ where: { userId, removedAt: null }, include: { transaction: { select: { id: true, amountCents: true } } }, orderBy: [{ dueDate: "asc" }, { id: "asc" }] }),
    db.subscription.findMany({ where: { userId, removedAt: null }, orderBy: [{ renewsOn: "asc" }, { id: "asc" }] }),
  ]);
  const byCategory = Object.fromEntries(expenseCategories.map((category) => [category, 0])) as Record<ExpenseCategory, number>;
  for (const transaction of transactions) byCategory[transaction.category] += transaction.amountCents;
  return {
    month, today: todayIn(preferences.timeZone),
    spentCents: transactions.reduce((sum, t) => sum + t.amountCents, 0), byCategory,
    monthlySubscriptionCents: Math.round(subscriptions.reduce((sum, s) => sum + s.amountCents / (s.interval === "YEARLY" ? 12 : 1), 0)),
    transactions: transactions.map((t) => ({ id: t.id, name: t.name, category: t.category, amountCents: t.amountCents, occurredOn: fromDbDate(t.occurredOn), billId: t.billId })),
    bills: bills.map((b) => ({ id: b.id, name: b.name, category: b.category, amountCents: b.amountCents, dueDate: fromDbDate(b.dueDate), paidAt: b.paidAt?.toISOString() ?? null, paidCents: b.paidAt ? b.transaction?.amountCents ?? b.amountCents : null, paymentId: b.paidAt ? b.transaction?.id ?? null : null, repeat: b.repeat, anchorDay: b.anchorDay, amountVaries: b.amountVaries })),
    subscriptions: subscriptions.map((s) => ({ id: s.id, name: s.name, amountCents: s.amountCents, renewsOn: fromDbDate(s.renewsOn), interval: s.interval })),
  };
}
export type MoneyOverview = Awaited<ReturnType<typeof listMoney>>;

export async function addExpense(userId: string, input: ExpenseInput): Promise<{ id: string }> {
  const valid = expenseSchema.parse(input);
  return db.transaction.create({
    data: { userId, name: valid.name, category: valid.category, amountCents: valid.amountCents, occurredOn: toDbDate(valid.occurredOn) },
    select: { id: true },
  });
}

export type PayResult = {
  /** "changed": it is no longer due on the date the person saw. "needs_amount": its amount changes each time and none was given. Neither pays anything. */
  status: "paid" | "already_paid" | "changed" | "needs_amount";
  nextId: string | null; nextDue: string | null;
  /** The expense this payment recorded. Taking the payment back names it, so an old Undo cannot remove a newer payment. */
  paymentId: string | null;
};
const notPaid = (status: PayResult["status"]): PayResult => ({ status, nextId: null, nextDue: null, paymentId: null });

const lockBill = (tx: Prisma.TransactionClient, userId: string, id: string) =>
  tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;

/**
 * Pays a bill once, however many times it is asked. A repeating bill gets its next one in the same step, with the same
 * reminders. `amountCents` is what was really paid, when that differs from the bill. `seenDue` is the due date the person
 * was looking at: skipping moves a bill to its next date, and a tab that missed that must not pay the wrong one.
 */
export async function payBill(userId: string, billId: string, amountCents?: number, seenDue?: string): Promise<PayResult> {
  const paid = paidAmountSchema.parse(amountCents);
  return db.$transaction(async (tx) => {
    const now = new Date();
    await lockBill(tx, userId, billId);
    const bill = await tx.bill.findFirst({ where: { id: billId, userId, paidAt: null, removedAt: null }, include: { reminders: true } });
    if (!bill) return notPaid("already_paid");
    if (seenDue !== undefined && fromDbDate(bill.dueDate) !== seenDue) return notPaid("changed");
    // The stored amount is only last time's. Using it would record a wrong expense and start the next bill from it.
    if (bill.amountVaries && paid === undefined) return notPaid("needs_amount");
    await tx.bill.updateMany({ where: { id: billId, userId }, data: { paidAt: now } });
    const preference = await tx.preference.findUniqueOrThrow({ where: { userId } });
    const payment = await tx.transaction.create({
      data: {
        userId, billId: bill.id, name: `${bill.name} bill`, category: bill.category,
        amountCents: paid ?? bill.amountCents, occurredOn: toDbDate(todayIn(preference.timeZone, now)),
      },
      select: { id: true },
    });
    if (bill.taskId) {
      // One that was already done keeps its own time, so taking the payment back leaves it done.
      await tx.task.updateMany({ where: { id: bill.taskId, userId, doneAt: null }, data: { doneAt: now, status: "DONE" } });
    }
    if (bill.repeat === "NONE") return { status: "paid", nextId: null, nextDue: null, paymentId: payment.id };
    // A next bill that was removed still points here, and only one may.
    await tx.bill.deleteMany({ where: { previousId: bill.id, userId, removedAt: { not: null } } });
    const due = nextDue(fromDbDate(bill.dueDate), bill.repeat, bill.anchorDay!);
    const next = await tx.bill.create({
      data: {
        userId, previousId: bill.id, name: bill.name, category: bill.category, dueDate: toDbDate(due),
        amountCents: bill.amountVaries ? paid ?? bill.amountCents : bill.amountCents,
        repeat: bill.repeat, anchorDay: bill.anchorDay, amountVaries: bill.amountVaries,
        reminders: { create: bill.reminders.map((r) => ({ userId, leadMinutes: r.leadMinutes, atMinutes: r.atMinutes })) },
      },
      select: { id: true },
    });
    return { status: "paid", nextId: next.id, nextDue: due, paymentId: payment.id };
  });
}

type SeriesBill = Prisma.BillGetPayload<{ include: { reminders: true } }>;
/** Whether the next bill is still what paying `bill` made of it. By value, so an edit that was undone does not count. */
function isUntouched(next: SeriesBill, bill: SeriesBill, paidCents: number): boolean {
  const rules = (b: SeriesBill) => b.reminders.map((r) => `${r.leadMinutes}@${r.atMinutes}`).sort().join();
  return next.name === bill.name && next.category === bill.category && next.repeat === bill.repeat
    && next.anchorDay === bill.anchorDay && next.amountVaries === bill.amountVaries
    && next.amountCents === (bill.amountVaries ? paidCents : bill.amountCents)
    && bill.repeat !== "NONE" && fromDbDate(next.dueDate) === nextDue(fromDbDate(bill.dueDate), bill.repeat, bill.anchorDay!)
    && rules(next) === rules(bill);
}

/**
 * Takes a payment back: its expense, the next bill it created, and the task it finished. Refused, with nothing changed, once
 * that next bill is paid too or was changed by hand (removing it first is the way on), and when `paymentId` is given and the
 * bill was paid again since.
 */
export async function markBillUnpaid(userId: string, billId: string, paymentId?: string): Promise<{ status: "unpaid" | "newer_paid" | "next_changed" | "paid_again" | "not_paid" }> {
  return db.$transaction(async (tx) => {
    // Lock the bill, then the one after it, so a payment at the same moment waits or is seen.
    await lockBill(tx, userId, billId);
    await tx.$queryRaw`SELECT "id" FROM "Bill" WHERE "previousId" = ${billId} AND "userId" = ${userId} FOR UPDATE`;
    const bill = await tx.bill.findFirst({ where: { id: billId, userId, paidAt: { not: null } }, include: { transaction: true, reminders: true, next: { include: { reminders: true } } } });
    if (!bill) return { status: "not_paid" };
    if (paymentId !== undefined && bill.transaction?.id !== paymentId) return { status: "paid_again" };
    if (bill.next?.paidAt) return { status: "newer_paid" };
    if (bill.next && !bill.next.removedAt && !isUntouched(bill.next, bill, bill.transaction?.amountCents ?? bill.amountCents)) return { status: "next_changed" };
    if (bill.next) await tx.bill.deleteMany({ where: { id: bill.next.id, userId } });
    await tx.transaction.deleteMany({ where: { billId, userId } });
    if (bill.taskId) {
      // Paying stamps both with the same moment. Any other time means the task was finished some other way.
      await tx.task.updateMany({ where: { id: bill.taskId, userId, doneAt: bill.paidAt }, data: { doneAt: null, status: "NOT_STARTED" } });
    }
    await tx.bill.updateMany({ where: { id: billId, userId }, data: { paidAt: null } });
    return { status: "unpaid" };
  });
}

const dayOf = (ymd: string) => Number(ymd.slice(8, 10));

export async function addBill(userId: string, input: BillInput): Promise<{ id: string }> {
  const { dueDate, ...bill } = billSchema.parse(input);
  return db.bill.create({
    data: { userId, ...bill, dueDate: toDbDate(dueDate), anchorDay: bill.repeat === "NONE" ? null : dayOf(dueDate) },
    select: { id: true },
  });
}

/** Changes an unpaid bill. A new due date starts a new day of the month, unless Undo says which day it was. */
export async function updateBill(userId: string, id: string, input: BillInput, anchorDay?: number): Promise<void> {
  const { dueDate, ...bill } = billSchema.parse(input);
  const given = anchorDaySchema.parse(anchorDay);
  await db.$transaction(async (tx) => {
    await lockBill(tx, userId, id);
    const old = await tx.bill.findFirst({ where: { id, userId, paidAt: null, removedAt: null } });
    if (!old) throw new Error("Bill not found");
    const kept = fromDbDate(old.dueDate) === dueDate ? old.anchorDay : null;
    await tx.bill.updateMany({
      where: { id, userId },
      data: { ...bill, dueDate: toDbDate(dueDate), anchorDay: bill.repeat === "NONE" ? null : given ?? kept ?? dayOf(dueDate) },
    });
  });
}

/** Moves a repeating bill to its next date without paying it. With `seenDue`, only if it is still due on the date the person saw. */
export async function skipBill(userId: string, id: string, seenDue?: string): Promise<{ status: "skipped" | "changed"; dueDate: string }> {
  return db.$transaction(async (tx) => {
    await lockBill(tx, userId, id);
    const bill = await tx.bill.findFirst({ where: { id, userId, paidAt: null, removedAt: null } });
    if (!bill || bill.repeat === "NONE") throw new Error("Bill not found");
    const due = fromDbDate(bill.dueDate);
    if (seenDue !== undefined && due !== seenDue) return { status: "changed", dueDate: due };
    const dueDate = nextDue(due, bill.repeat, bill.anchorDay!);
    await tx.bill.updateMany({ where: { id, userId }, data: { dueDate: toDbDate(dueDate) } });
    return { status: "skipped", dueDate };
  });
}

export async function addSubscription(userId: string, input: SubscriptionInput): Promise<{ id: string }> {
  const valid = subscriptionSchema.parse(input);
  return db.subscription.create({
    data: { userId, name: valid.name, amountCents: valid.amountCents, renewsOn: toDbDate(valid.renewsOn), interval: valid.interval },
    select: { id: true },
  });
}

export async function updateSubscription(userId: string, id: string, input: SubscriptionInput): Promise<void> {
  const { renewsOn, ...subscription } = subscriptionSchema.parse(input);
  const result = await db.subscription.updateMany({ where: { id, userId, removedAt: null }, data: { ...subscription, renewsOn: toDbDate(renewsOn) } });
  if (result.count !== 1) throw new Error("Subscription not found");
}

/** Undo is only offered for seconds, so a day is plenty. */
const REMOVED_FOR_GOOD_MS = 86_400_000;
async function purgeRemoved(userId: string): Promise<void> {
  const where = { userId, removedAt: { lt: new Date(Date.now() - REMOVED_FOR_GOOD_MS) } };
  await Promise.all([db.bill.deleteMany({ where }), db.subscription.deleteMany({ where })]);
}

/** Hides the caller's own unpaid bill, so Undo can bring back the same one. Returns whether anything was removed. */
export async function removeBill(userId: string, billId: string): Promise<boolean> {
  await purgeRemoved(userId);
  return (await db.bill.updateMany({ where: { id: billId, userId, paidAt: null, removedAt: null }, data: { removedAt: new Date() } })).count === 1;
}
export async function restoreBill(userId: string, billId: string): Promise<boolean> {
  return (await db.bill.updateMany({ where: { id: billId, userId, removedAt: { not: null } }, data: { removedAt: null } })).count === 1;
}

export async function removeSubscription(userId: string, subscriptionId: string): Promise<boolean> {
  await purgeRemoved(userId);
  return (await db.subscription.updateMany({ where: { id: subscriptionId, userId, removedAt: null }, data: { removedAt: new Date() } })).count === 1;
}
export async function restoreSubscription(userId: string, subscriptionId: string): Promise<boolean> {
  return (await db.subscription.updateMany({ where: { id: subscriptionId, userId, removedAt: { not: null } }, data: { removedAt: null } })).count === 1;
}
