import type { MoneyOverview } from "@/server/money";
import type { ExpenseInput } from "./money-input";

const txId = (tempId: string) => "tmp-" + tempId;

/** When a bill was paid and how much for. Both are null while it is unpaid. Which payment it was comes with the next refetch. */
export type Payment = { paidAt: string | null; paidCents: number | null };
export const setPayment = (data: MoneyOverview, billId: string, { paidAt, paidCents }: Payment): MoneyOverview =>
  ({ ...data, bills: data.bills.map((b) => (b.id === billId ? { ...b, paidAt, paymentId: null, paidCents: paidAt ? paidCents ?? b.amountCents : null } : b)) });

/** Marks one bill paid. Other bills are untouched. */
export const markPaid = (data: MoneyOverview, billId: string, at: Date, paidCents: number | null = null): MoneyOverview =>
  setPayment(data, billId, { paidAt: at.toISOString(), paidCents });
export const markUnpaid = (data: MoneyOverview, billId: string): MoneyOverview => setPayment(data, billId, { paidAt: null, paidCents: null });

/** Adds a pending expense to the month it falls in. Safe to apply twice for the same tempId. */
export function addExpenseTx(data: MoneyOverview, input: ExpenseInput, tempId: string): MoneyOverview {
  const base = dropTx(data, tempId);
  if (!input.occurredOn.startsWith(base.month)) return base;
  const tx = { id: txId(tempId), name: input.name, category: input.category, amountCents: input.amountCents, occurredOn: input.occurredOn, billId: null };
  const at = base.transactions.findIndex((t) => t.occurredOn <= input.occurredOn);
  const transactions = [...base.transactions];
  transactions.splice(at === -1 ? transactions.length : at, 0, tx);
  return {
    ...base, transactions,
    spentCents: base.spentCents + input.amountCents,
    byCategory: { ...base.byCategory, [input.category]: base.byCategory[input.category] + input.amountCents },
  };
}

/** Removes a pending expense, undoing its effect on the totals. */
export function dropTx(data: MoneyOverview, tempId: string): MoneyOverview {
  const tx = data.transactions.find((t) => t.id === txId(tempId));
  if (!tx) return data;
  return {
    ...data,
    transactions: data.transactions.filter((t) => t !== tx),
    spentCents: data.spentCents - tx.amountCents,
    byCategory: { ...data.byCategory, [tx.category]: data.byCategory[tx.category] - tx.amountCents },
  };
}
