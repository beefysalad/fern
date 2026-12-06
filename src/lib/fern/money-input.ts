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
