"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { addBill, addExpense, addSubscription, listMoney, markBillUnpaid, payBill, removeBill, removeSubscription, restoreBill, restoreSubscription, skipBill, updateBill, updateSubscription } from "@/server/money";
import { anchorDaySchema, billSchema, expenseSchema, paidAmountSchema, subscriptionSchema, type BillInput, type ExpenseInput, type SubscriptionInput } from "@/lib/fern/money-input";

const idSchema = z.string().min(1).max(128);
/** The due date on screen. Required, so a tab that is behind cannot pay or skip another date. */
const seenDueSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function fetchMoney(month: string) {
  const user = await requireUser();
  return listMoney(user.id, z.string().regex(/^\d{4}-\d{2}$/).parse(month));
}
export async function recordExpense(input: ExpenseInput) {
  const user = await requireUser();
  const valid = expenseSchema.parse(input);
  return addExpense(user.id, { name: valid.name, category: valid.category, amountCents: valid.amountCents, occurredOn: valid.occurredOn });
}
export async function markBillPaid(billId: string, seenDue: string, amountCents?: number) {
  const user = await requireUser();
  return payBill(user.id, idSchema.parse(billId), paidAmountSchema.parse(amountCents), seenDueSchema.parse(seenDue));
}
export async function createBill(input: BillInput) {
  const user = await requireUser();
  return addBill(user.id, billSchema.parse(input));
}
export async function createSubscription(input: SubscriptionInput) {
  const user = await requireUser();
  return addSubscription(user.id, subscriptionSchema.parse(input));
}
export async function deleteBill(billId: string) {
  const user = await requireUser();
  return removeBill(user.id, idSchema.parse(billId));
}
export async function deleteSubscription(subscriptionId: string) {
  const user = await requireUser();
  return removeSubscription(user.id, idSchema.parse(subscriptionId));
}
export async function undoBillPaid(billId: string, paymentId?: string) {
  const user = await requireUser();
  return markBillUnpaid(user.id, idSchema.parse(billId), idSchema.optional().parse(paymentId));
}
export async function editBill(billId: string, input: BillInput, anchorDay?: number) {
  const user = await requireUser();
  await updateBill(user.id, idSchema.parse(billId), billSchema.parse(input), anchorDaySchema.parse(anchorDay));
}
export async function editSubscription(subscriptionId: string, input: SubscriptionInput) {
  const user = await requireUser();
  await updateSubscription(user.id, idSchema.parse(subscriptionId), subscriptionSchema.parse(input));
}
export async function skipBillOnce(billId: string, seenDue: string) {
  const user = await requireUser();
  return skipBill(user.id, idSchema.parse(billId), seenDueSchema.parse(seenDue));
}
export async function undoDeleteBill(billId: string) {
  const user = await requireUser();
  return restoreBill(user.id, idSchema.parse(billId));
}
export async function undoDeleteSubscription(subscriptionId: string) {
  const user = await requireUser();
  return restoreSubscription(user.id, idSchema.parse(subscriptionId));
}
