import { z } from "zod";
import { toDbDate } from "./dates";
import { parseExp } from "./utils";

export const expenseCategories = ["HOUSING", "FOOD", "TRANSPORT", "FUN", "HEALTH", "OTHER"] as const;
export type ExpenseCategory = typeof expenseCategories[number];
export const expenseSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(expenseCategories),
  amountCents: z.number().int().positive().max(2147483647),
  occurredOn: z.string().refine((value) => { try { toDbDate(value); return true; } catch { return false; } }, "Invalid date"),
}).strict();
export type ExpenseInput = z.infer<typeof expenseSchema>;

/** Parse the prototype's quick expense syntax without persisting floating-point money. */
export function parseExpenseInput(raw: string, today: string): ExpenseInput | null {
  const match = raw.trim().match(/(?:^|\s)[$₱]?(\d+(?:\.\d{1,2})?)$/);
  if (!match) return null;
  const [whole, fractional = ""] = match[1].split(".");
  const amountCents = Number(whole) * 100 + Number(fractional.padEnd(2, "0"));
  const parsed = parseExp(raw);
  if (!parsed) return null;
  const result = expenseSchema.safeParse({ name: parsed.name, category: parsed.cat.toUpperCase(), amountCents, occurredOn: today });
  return result.success ? result.data : null;
}

const dateField = z.string().refine((value) => { try { toDbDate(value); return true; } catch { return false; } }, "Invalid date");
const amountField = z.number().int().positive().max(2147483647);
export const billSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(expenseCategories),
  amountCents: amountField,
  dueDate: dateField,
  repeat: z.enum(["NONE", "MONTHLY", "YEARLY"]).default("NONE"),
  /** The amount is different each time, so paying asks for it. Only means something on a repeating bill. */
  amountVaries: z.boolean().default(false),
}).strict().transform((bill) => ({ ...bill, amountVaries: bill.repeat !== "NONE" && bill.amountVaries }));
export type BillInput = z.input<typeof billSchema>;
export const paidAmountSchema = amountField.optional();
export const anchorDaySchema = z.number().int().min(1).max(31).optional();
export const subscriptionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  amountCents: amountField,
  renewsOn: dateField,
  interval: z.enum(["MONTHLY", "YEARLY"]),
}).strict();
export type SubscriptionInput = z.infer<typeof subscriptionSchema>;

/** Parses a typed peso amount ("1200", "₱1,200.50") into exact centavos. Null for junk, zero or negatives. */
export function parseAmountInput(raw: string): number | null {
  const match = raw.trim().replace(/^[$₱]\s*/, "").replace(/,/g, "").match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || 0);
  return cents > 0 && cents <= 2147483647 ? cents : null;
}
