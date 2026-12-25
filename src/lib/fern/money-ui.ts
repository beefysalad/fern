import type { MoneyOverview } from "@/server/money";
import { addDays, toDbDate, diffDays } from "./dates";

const labels = { HOUSING: "Housing", FOOD: "Food", TRANSPORT: "Transport", FUN: "Fun", HEALTH: "Health", OTHER: "Other" } as const;
// Date-only transport values are UTC midnights, so this measures calendar days, not elapsed local days.
const dayOffset = (date: string, today: string) => (toDbDate(date).getTime() - toDbDate(today).getTime()) / 86_400_000;
const sumPesos = (amounts: number[]) => amounts.reduce((total, amt) => total + Math.round(amt * 100), 0) / 100;

/** Adds calendar months to a YYYY-MM-DD date, clamping to the end of a shorter month (Jan 31 + 1 month = Feb 28). */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12), month = index % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** When a repeating bill is due after `ymd`. `anchorDay` is the day it was made for, so a bill due on the 31st returns to the 31st after February. */
export function nextDue(ymd: string, repeat: "MONTHLY" | "YEARLY", anchorDay: number): string {
  // The 1st always exists, so the month is right before the day is clamped to it.
  const first = addMonths(`${ymd.slice(0, 7)}-01`, repeat === "YEARLY" ? 12 : 1);
  const [y, m] = first.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${first.slice(0, 7)}-${String(Math.min(anchorDay, lastDay)).padStart(2, "0")}`;
}

/** The stored date is the last known renewal. This rolls it forward to the first renewal on or after today. */
export function nextRenewal(renewsOn: string, interval: "MONTHLY" | "YEARLY", today: string): string {
  const step = interval === "YEARLY" ? 12 : 1;
  let next = renewsOn;
  for (let n = step; next < today; n += step) next = addMonths(renewsOn, n);
  return next;
}

export type Commitment = {
  key: string;
  kind: "bill" | "renewal";
  id: string;
  name: string;
  /** Category for a bill, "Renewal" for a subscription. */
  note: string;
  amt: number;
  /** Days from today. Negative means overdue. */
  days: number;
  ymd: string;
  repeat: "NONE" | "MONTHLY" | "YEARLY";
  /** The amount is only what it was last time. Paying asks for the real one. */
  varies: boolean;
};

export type CommitmentGroup = { key: "overdue" | "week" | "next" | "later"; label: string; total: number; items: Commitment[] };

export const REPEAT_LABEL = { NONE: "Never", MONTHLY: "Monthly", YEARLY: "Yearly" } as const;

export function moneyForView(data: MoneyOverview, today: string) {
  const bills = data.bills.map((b) => ({ id: b.id, name: b.name, cat: labels[b.category], amt: b.amountCents / 100, due: dayOffset(b.dueDate, today), ymd: b.dueDate, paid: !!b.paidAt,
    paidAt: b.paidAt, paidAmt: (b.paidCents ?? b.amountCents) / 100, amountCents: b.amountCents, category: b.category, repeat: b.repeat, anchorDay: b.anchorDay, varies: b.amountVaries }));
  const subs = data.subscriptions.map((s) => {
    const ymd = nextRenewal(s.renewsOn, s.interval, today);
    const yearlyCents = s.interval === "YEARLY" ? s.amountCents : s.amountCents * 12;
    return { id: s.id, name: s.name, amt: s.amountCents / 100, renew: dayOffset(ymd, today), ymd, renewsOn: s.renewsOn, amountCents: s.amountCents, interval: s.interval, yearly: yearlyCents / 100 };
  });
  const commitments: Commitment[] = [
    ...bills.filter((b) => !b.paid).map((b): Commitment => ({ key: "b" + b.id, kind: "bill", id: b.id, name: b.name, note: b.cat, amt: b.amt, days: b.due, ymd: b.ymd, repeat: b.repeat, varies: b.varies })),
    ...subs.map((s): Commitment => ({ key: "s" + s.id, kind: "renewal", id: s.id, name: s.name, note: "Renewal", amt: s.amt, days: s.renew, ymd: s.ymd, repeat: s.interval, varies: false })),
  ].sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  return {
    spent: data.spentCents / 100,
    subscriptionTotal: data.monthlySubscriptionCents / 100,
    tx: data.transactions.map((t) => ({ id: t.id, name: t.name, cat: labels[t.category], amt: t.amountCents / 100, occurredOn: t.occurredOn, day: dayOffset(t.occurredOn, today) })),
    bills,
    subs,
    /** Newest payment first. */
    paid: bills.filter((b) => b.paid).sort((a, b) => b.paidAt!.localeCompare(a.paidAt!)),
    commitments,
    ...summarize(commitments, subs.map((s) => s.yearly), today),
  };
}

/** Totals and groupings over commitments. Pure, so it can be tested without a database. */
export function summarize(commitments: Commitment[], yearlyCosts: number[], today: string) {
  const within = (from: number, to: number) => commitments.filter((c) => c.days >= from && c.days <= to);
  const overdue = commitments.filter((c) => c.days < 0);
  const week = within(0, 6);
  const groups: CommitmentGroup[] = ([
    ["overdue", "Overdue", overdue],
    ["week", "This week", week],
    ["next", "Next week", within(7, 13)],
    ["later", "Later", within(14, Infinity)],
  ] as const).map(([key, label, items]) => ({ key, label, items, total: sumPesos(items.map((c) => c.amt)) })).filter((g) => g.items.length > 0);
  const weeks = [0, 1, 2, 3].map((i) => ({ from: addDays(today, i * 7), total: sumPesos(within(i * 7, i * 7 + 6).map((c) => c.amt)) }));
  return {
    groups, weeks,
    overdueTotal: sumPesos(overdue.map((c) => c.amt)), overdueCount: overdue.length,
    weekTotal: sumPesos(week.map((c) => c.amt)), weekCount: week.length,
    monthTotal: sumPesos(within(0, 29).map((c) => c.amt)), monthCount: within(0, 29).length,
    yearlySubscriptions: sumPesos(yearlyCosts),
  };
}

export function expenseDayLabel(ymd: string, today: string): string {
  if (ymd === today) return "Today";
  if (ymd === addDays(today, -1)) return "Yesterday";
  return toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

/** "Dec 9" and "Wed" for a calendar day, independent of the machine's time zone. */
export function dayParts(ymd: string): { date: string; weekday: string } {
  const at = toDbDate(ymd);
  return {
    date: at.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
    weekday: at.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }),
  };
}

/** "Jan 5", or "Jan 5, 2028" when it is far enough from `today` that another year could be meant. */
export function dateLabel(ymd: string, today: string): string {
  const { date } = dayParts(ymd);
  return Math.abs(diffDays(ymd, today)) > 180 ? `${date}, ${ymd.slice(0, 4)}` : date;
}

/**
 * The renewal date to store after an edit. `ymd` is the next renewal, the one on screen. Left alone, the stored date stays,
 * so a renewal on the 31st is not moved to the 28th. With another interval the stored date would lead to another day.
 */
export function renewalToSave(old: { ymd: string; renewsOn: string; interval: "MONTHLY" | "YEARLY" } | undefined, ymd: string, interval: "MONTHLY" | "YEARLY"): string {
  return old && ymd === old.ymd && interval === old.interval ? old.renewsOn : ymd;
}

/** "Due today", "Renews in 5 days", "3 days late". */
export function whenLabel(days: number, verb: "Due" | "Renews"): string {
  if (days < 0) return `${-days} ${days === -1 ? "day" : "days"} late`;
  if (days === 0) return `${verb} today`;
  if (days === 1) return `${verb} tomorrow`;
  return `${verb} in ${days} days`;
}
