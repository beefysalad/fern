import { describe, expect, it } from "vitest";
import { expandOccurrences, type Repeat } from "./recurrence";

const at = (s: string) => new Date(s);
const series = (startsAt: string, endsAt: string, repeat: Repeat, repeatUntil: string | null = null) => ({ startsAt, endsAt, repeat, repeatUntil });
const starts = (r: { startsAt: string }[]) => r.map((o) => o.startsAt);
const wide = { from: at("2026-12-01T00:00:00Z"), to: at("2027-01-01T00:00:00Z") };

describe("expandOccurrences", () => {
  it("returns the single event when it does not repeat and overlaps the range", () => {
    const e = series("2026-12-07T09:00:00.000Z", "2026-12-07T10:00:00.000Z", "NONE");
    expect(expandOccurrences(e, wide, "UTC")).toEqual([{ startsAt: e.startsAt, endsAt: e.endsAt }]);
    expect(expandOccurrences(e, { from: at("2026-12-08T00:00:00Z"), to: at("2026-12-09T00:00:00Z") }, "UTC")).toEqual([]);
  });

  it("repeats daily, including the anchor", () => {
    const e = series("2026-12-07T09:00:00.000Z", "2026-12-07T09:30:00.000Z", "DAILY");
    const r = expandOccurrences(e, { from: at("2026-12-07T00:00:00Z"), to: at("2026-12-10T00:00:00Z") }, "UTC");
    expect(starts(r)).toEqual(["2026-12-07T09:00:00.000Z", "2026-12-08T09:00:00.000Z", "2026-12-09T09:00:00.000Z"]);
    expect(r[1].endsAt).toBe("2026-12-08T09:30:00.000Z");
  });

  it("repeats every 7 days for weekly", () => {
    const e = series("2026-12-07T09:00:00.000Z", "2026-12-07T10:00:00.000Z", "WEEKLY");
    expect(starts(expandOccurrences(e, wide, "UTC"))).toEqual([
      "2026-12-07T09:00:00.000Z", "2026-12-14T09:00:00.000Z", "2026-12-21T09:00:00.000Z", "2026-12-28T09:00:00.000Z",
    ]);
  });

  it("keeps the same local time across a daylight-saving change", () => {
    // 09:00 EST on Mon 2 Mar 2026 = 14:00Z. US clocks go forward on 8 Mar, so 9 Mar onwards is EDT (UTC-4).
    const e = series("2026-03-02T14:00:00.000Z", "2026-03-02T15:00:00.000Z", "WEEKLY");
    const r = expandOccurrences(e, { from: at("2026-03-01T00:00:00Z"), to: at("2026-03-20T00:00:00Z") }, "America/New_York");
    expect(starts(r)).toEqual(["2026-03-02T14:00:00.000Z", "2026-03-09T13:00:00.000Z", "2026-03-16T13:00:00.000Z"]);
  });

  it("skips weekends for weekdays but keeps an anchor that falls on one", () => {
    const e = series("2026-12-05T09:00:00.000Z", "2026-12-05T10:00:00.000Z", "WEEKDAYS"); // a Saturday
    const r = expandOccurrences(e, { from: at("2026-12-05T00:00:00Z"), to: at("2026-12-15T00:00:00Z") }, "UTC");
    expect(starts(r).map((s) => s.slice(0, 10))).toEqual(["2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"]);
  });

  it("repeats monthly on the same day and skips months without it", () => {
    const e = series("2026-01-31T09:00:00.000Z", "2026-01-31T10:00:00.000Z", "MONTHLY");
    const r = expandOccurrences(e, { from: at("2026-01-01T00:00:00Z"), to: at("2026-05-01T00:00:00Z") }, "UTC");
    expect(starts(r).map((s) => s.slice(0, 10))).toEqual(["2026-01-31", "2026-03-31"]);
  });

  it("includes the until day and stops after it", () => {
    const e = series("2026-12-07T09:00:00.000Z", "2026-12-07T10:00:00.000Z", "DAILY", "2026-12-09");
    expect(starts(expandOccurrences(e, wide, "UTC")).map((s) => s.slice(0, 10))).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
  });

  it("reads the until day in the user's zone", () => {
    // 07:00 in Manila (UTC+8) is 23:00Z the day before, so the local day matters.
    const e = series("2026-12-06T23:00:00.000Z", "2026-12-07T00:00:00.000Z", "DAILY", "2026-12-08");
    expect(expandOccurrences(e, wide, "Asia/Manila")).toHaveLength(2);
  });

  it("starts from a series anchored long before the range", () => {
    const e = series("2024-01-01T09:00:00.000Z", "2024-01-01T10:00:00.000Z", "WEEKLY"); // Mondays
    const r = expandOccurrences(e, { from: at("2026-12-07T00:00:00Z"), to: at("2026-12-09T00:00:00Z") }, "UTC");
    expect(starts(r)).toEqual(["2026-12-07T09:00:00.000Z"]);
  });

  it("includes an occurrence that began before the range but is still running", () => {
    const e = series("2026-12-07T23:00:00.000Z", "2026-12-08T01:00:00.000Z", "DAILY");
    const r = expandOccurrences(e, { from: at("2026-12-08T00:00:00Z"), to: at("2026-12-08T12:00:00Z") }, "UTC");
    expect(starts(r)).toEqual(["2026-12-07T23:00:00.000Z"]);
  });
});
