"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { addBill, addExpense, addSubscription, listMoney, payBill, removeBill, removeSubscription } from "@/server/money";
import { billSchema, expenseSchema, subscriptionSchema, type BillInput, type ExpenseInput, type SubscriptionInput } from "@/lib/fern/money-input";

export async function fetchMoney(month: string) {
  const user = await requireUser();
  return listMoney(user.id, z.string().regex(/^\d{4}-\d{2}$/).parse(month));
}
export async function recordExpense(input: ExpenseInput) {
  const user = await requireUser();
  const valid = expenseSchema.parse(input);
  return addExpense(user.id, { name: valid.name, category: valid.category, amountCents: valid.amountCents, occurredOn: valid.occurredOn });
}
export async function markBillPaid(billId: string) {
  const user = await requireUser();
  return payBill(user.id, z.string().min(1).max(128).parse(billId));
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
  return removeBill(user.id, z.string().min(1).max(128).parse(billId));
}
export async function deleteSubscription(subscriptionId: string) {
  const user = await requireUser();
  return removeSubscription(user.id, z.string().min(1).max(128).parse(subscriptionId));
}
