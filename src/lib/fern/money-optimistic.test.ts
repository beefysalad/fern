import { describe, expect, it } from "vitest";
import type { MoneyOverview } from "@/server/money";
import { addExpenseTx, dropTx, markPaid, markUnpaid } from "./money-optimistic";
import { moneyForView } from "./money-ui";

const base: MoneyOverview = {
  month: "2026-12", today: "2026-12-16", spentCents: 1000,
  byCategory: { HOUSING: 0, FOOD: 1000, TRANSPORT: 0, FUN: 0, HEALTH: 0, OTHER: 0 },
  monthlySubscriptionCents: 0,
  transactions: [{ id: "x1", name: "Lunch", category: "FOOD", amountCents: 1000, occurredOn: "2026-12-15", billId: null }],
  bills: [
    { id: "b1", name: "Rent", category: "HOUSING", amountCents: 50000, dueDate: "2026-12-20", paidAt: null, paidCents: null, paymentId: null, repeat: "NONE", anchorDay: null, amountVaries: false },
    { id: "b2", name: "Power", category: "OTHER", amountCents: 8000, dueDate: "2026-12-22", paidAt: null, paidCents: null, paymentId: null, repeat: "NONE", anchorDay: null, amountVaries: false },
  ],
  subscriptions: [],
};
const today = "2026-12-16";
const input = { name: "Coffee", category: "FOOD" as const, amountCents: 450, occurredOn: today };

describe("markPaid", () => {
  it("remembers what was really paid, and forgets it when marked unpaid", () => {
    const paid = markPaid(base, "b1", new Date("2026-12-16T01:00:00Z"), 51000);
    expect(moneyForView(paid, today).paid).toMatchObject([{ id: "b1", paidAmt: 510 }]);
    expect(markUnpaid(paid, "b1").bills).toEqual(base.bills);
  });

  it("pays only that bill", () => {
    const view = moneyForView(markPaid(base, "b1", new Date("2026-12-16T01:00:00Z")), today);
    expect(view.bills.find((b) => b.id === "b1")!.paid).toBe(true);
    expect(view.bills.find((b) => b.id === "b2")!.paid).toBe(false);
  });
});

describe("addExpenseTx / dropTx", () => {
  it("raises spent by the amount", () => {
    expect(moneyForView(addExpenseTx(base, input, "t1"), today).spent).toBeCloseTo(14.5);
  });
  it("is idempotent per tempId", () => {
    expect(addExpenseTx(addExpenseTx(base, input, "t1"), input, "t1").spentCents).toBe(1450);
  });
  it("drop restores the original", () => {
    expect(dropTx(addExpenseTx(base, input, "t1"), "t1")).toEqual(base);
  });
});
