"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { addExpense, listMoney, payBill } from "@/server/money";
import { expenseSchema, type ExpenseInput } from "@/lib/fern/money-input";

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
