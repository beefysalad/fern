import { describe, expect, it } from "vitest";
import { addMonths, dayParts, nextRenewal, summarize, whenLabel, type Commitment, nextDue } from "./money-ui";

const item = (name: string, days: number, amt: number, kind: Commitment["kind"] = "bill"): Commitment =>
  ({ key: name, kind, id: name, name, note: "", amt, days, ymd: "2026-12-07" });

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
