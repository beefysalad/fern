import type { Category } from "./types";
import type { MoneyOverview } from "@/server/money";
import { addDays, toDbDate } from "./dates";

const labels = { HOUSING: "Housing", FOOD: "Food", TRANSPORT: "Transport", FUN: "Fun", HEALTH: "Health", OTHER: "Other" } as const;
// Date-only transport values are UTC midnights, so this measures calendar days, not elapsed local days.
const dayOffset = (date: string, today: string) => (toDbDate(date).getTime() - toDbDate(today).getTime()) / 86_400_000;

export function moneyForView(data: MoneyOverview, today: string) {
  return {
    budget: data.budgetCents / 100,
    spent: data.spentCents / 100,
    subscriptionTotal: data.monthlySubscriptionCents / 100,
    cats: (Object.entries(data.byCategory).filter(([, cents]) => cents > 0).map(([category, cents]) => [labels[category as keyof typeof labels], cents / 100]) as [Category, number][]).sort((a, b) => b[1] - a[1]),
    tx: data.transactions.map((t) => ({ id: t.id, name: t.name, cat: labels[t.category], amt: t.amountCents / 100, occurredOn: t.occurredOn, day: dayOffset(t.occurredOn, today) })),
    bills: data.bills.map((b) => ({ id: b.id, name: b.name, cat: labels[b.category], amt: b.amountCents / 100, due: dayOffset(b.dueDate, today), paid: !!b.paidAt })),
    subs: data.subscriptions.map((s) => ({ id: s.id, name: s.name, amt: s.amountCents / 100, renew: dayOffset(s.renewsOn, today) })),
  };
}

export function expenseDayLabel(ymd: string, today: string): string {
  if (ymd === today) return "Today";
  if (ymd === addDays(today, -1)) return "Yesterday";
  return toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}
