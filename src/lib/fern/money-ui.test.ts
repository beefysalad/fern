import { describe, expect, it } from "vitest";
import { addMonths, dayParts, nextRenewal, summarize, whenLabel, type Commitment, nextDue, moneyForView, dateLabel, renewalToSave } from "./money-ui";

const item = (name: string, days: number, amt: number, kind: Commitment["kind"] = "bill"): Commitment =>
  ({ key: name, kind, id: name, name, note: "", amt, days, ymd: "2026-12-07", repeat: "NONE", varies: false });

describe("addMonths", () => {
  it("clamps to the end of a shorter month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });
  it("crosses year boundaries in both directions", () => {
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -2)).toBe("2025-11-15");
  });
});

describe("nextRenewal", () => {
  it("keeps a renewal that has not happened yet", () => {
    expect(nextRenewal("2026-12-20", "MONTHLY", "2026-12-07")).toBe("2026-12-20");
    expect(nextRenewal("2026-12-07", "MONTHLY", "2026-12-07")).toBe("2026-12-07");
  });
  it("rolls a stale monthly renewal forward, keeping the original day of month", () => {
    expect(nextRenewal("2026-08-31", "MONTHLY", "2026-12-07")).toBe("2026-12-31");
    expect(nextRenewal("2026-10-05", "MONTHLY", "2026-12-07")).toBe("2027-01-05");
  });
  it("rolls a stale yearly renewal forward a year at a time", () => {
    expect(nextRenewal("2024-12-01", "YEARLY", "2026-12-07")).toBe("2027-12-01");
  });
});

describe("summarize", () => {
  const today = "2026-12-07";
  const items = [item("Phone", -2, 380), item("Spotify", 1, 119.9, "renewal"), item("Rent", 5, 9000), item("Internet", 11, 1699), item("Insurance", 17, 1125.5), item("Gym", 27, 1450, "renewal"), item("Domain", 40, 800, "renewal")];
  const result = summarize(items, [1438.8, 800], today);

  it("splits commitments into overdue, this week, next week and later, hiding empty groups", () => {
    expect(result.groups.map((g) => [g.key, g.items.length])).toEqual([["overdue", 1], ["week", 2], ["next", 1], ["later", 3]]);
    expect(summarize([item("Rent", 5, 9000)], [], today).groups.map((g) => g.key)).toEqual(["week"]);
  });
  it("totals without floating point drift", () => {
    expect(result.weekTotal).toBe(9119.9);
    expect(result.overdueTotal).toBe(380);
    expect(result.monthTotal).toBe(9119.9 + 1699 + 1125.5 + 1450);
    expect(result.yearlySubscriptions).toBe(2238.8);
  });
  it("buckets the next four weeks, starting today", () => {
    expect(result.weeks.map((w) => w.from)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(result.weeks.map((w) => w.total)).toEqual([9119.9, 1699, 1125.5, 1450]);
  });
});

describe("labels", () => {
  it("formats calendar days without the machine's time zone", () => {
    expect(dayParts("2026-12-09")).toEqual({ date: "Dec 9", weekday: "Wed" });
  });
  it("describes how soon something is", () => {
    expect(whenLabel(-1, "Due")).toBe("1 day late");
    expect(whenLabel(-3, "Due")).toBe("3 days late");
    expect(whenLabel(0, "Due")).toBe("Due today");
    expect(whenLabel(1, "Renews")).toBe("Renews tomorrow");
    expect(whenLabel(9, "Renews")).toBe("Renews in 9 days");
  });
});

describe("nextDue", () => {
  it("goes back to the original day after a shorter month", () => {
    expect(nextDue("2027-01-31", "MONTHLY", 31)).toBe("2027-02-28");
    expect(nextDue("2027-02-28", "MONTHLY", 31)).toBe("2027-03-31");
    expect(nextDue("2027-04-30", "MONTHLY", 30)).toBe("2027-05-30");
  });
  it("crosses the year and handles leap days", () => {
    expect(nextDue("2026-12-28", "MONTHLY", 28)).toBe("2027-01-28");
    expect(nextDue("2028-02-29", "YEARLY", 29)).toBe("2029-02-28");
    expect(nextDue("2031-02-28", "YEARLY", 29)).toBe("2032-02-29");
  });
});

describe("moneyForView", () => {
  const bill = { category: "OTHER" as const, amountCents: 100, repeat: "NONE" as const, anchorDay: null, amountVaries: false, paidAt: null, paidCents: null, paymentId: null };
  it("lists what is due however far away it is, and paid bills newest first", () => {
    const view = moneyForView({
      month: "2026-12", today: "2026-12-07", spentCents: 0, byCategory: { HOUSING: 0, FOOD: 0, TRANSPORT: 0, FUN: 0, HEALTH: 0, OTHER: 0 }, monthlySubscriptionCents: 0, transactions: [], subscriptions: [],
      bills: [
        { ...bill, id: "far", name: "Insurance", dueDate: "2027-11-30", repeat: "YEARLY", anchorDay: 30 },
        { ...bill, id: "old", name: "Old", dueDate: "2026-11-01", paidAt: "2026-11-01T00:00:00.000Z", paidCents: 100, paymentId: "t1" },
        { ...bill, id: "new", name: "New", dueDate: "2026-10-01", paidAt: "2026-12-01T00:00:00.000Z", paidCents: 250, paymentId: "t2" },
      ],
    }, "2026-12-07");
    expect(view.groups.map((g) => [g.key, g.items.map((c) => c.id)])).toEqual([["later", ["far"]]]);
    expect(view.monthTotal).toBe(0);
    expect(view.paid.map((b) => [b.id, b.paidAmt])).toEqual([["new", 2.5], ["old", 1]]);
  });
});

describe("dateLabel", () => {
  it("adds the year only when the same date this year could be meant", () => {
    expect(dateLabel("2027-01-05", "2026-12-25")).toBe("Jan 5");
    expect(dateLabel("2027-12-25", "2026-12-25")).toBe("Dec 25, 2027");
    expect(dateLabel("2025-12-20", "2026-12-25")).toBe("Dec 20, 2025");
  });
});

describe("renewalToSave", () => {
  const old = { ymd: "2027-02-28", renewsOn: "2026-01-31", interval: "MONTHLY" as const };
  it("keeps the stored day when neither the date nor the interval changed", () => expect(renewalToSave(old, "2027-02-28", "MONTHLY")).toBe("2026-01-31"));
  it("saves the date on screen when the interval changed", () => expect(renewalToSave(old, "2027-02-28", "YEARLY")).toBe("2027-02-28"));
  it("saves a new date", () => {
    expect(renewalToSave(old, "2027-03-05", "MONTHLY")).toBe("2027-03-05");
    expect(renewalToSave(undefined, "2027-03-05", "MONTHLY")).toBe("2027-03-05");
  });
});
