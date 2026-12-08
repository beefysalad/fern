import { describe, expect, it } from "vitest";
import { addDays, dayRangeUtc, diffDays, utcToZoned, zonedTimeToUtc, fromDbDate, monthRange, toDbDate, todayIn } from "./dates";

describe("todayIn", () => {
  it("uses the local calendar day at 23:30 and 00:30 in Los Angeles", () => {
    // 2026-03-10 23:30 PDT = 2026-03-11 06:30Z; 00:30 PDT on the 11th = 07:30Z
    expect(todayIn("America/Los_Angeles", new Date("2026-03-11T06:30:00Z"))).toBe("2026-03-10");
    expect(todayIn("America/Los_Angeles", new Date("2026-03-11T07:30:00Z"))).toBe("2026-03-11");
  });

  it("uses the local calendar day at 23:30 and 00:30 in Auckland", () => {
    // 2026-07-10 23:30 NZST = 11:30Z; 00:30 on the 11th = 12:30Z
    expect(todayIn("Pacific/Auckland", new Date("2026-07-10T11:30:00Z"))).toBe("2026-07-10");
    expect(todayIn("Pacific/Auckland", new Date("2026-07-10T12:30:00Z"))).toBe("2026-07-11");
  });

  it("rejects an invalid time zone", () => {
    expect(() => todayIn("Mars/Base", new Date())).toThrow();
  });
});

describe("addDays", () => {
  it("crosses month, year and leap-day boundaries", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("toDbDate / fromDbDate", () => {
  it("round trips every day of a year without shifting", () => {
    let d = "2026-01-01";
    for (let i = 0; i < 365; i++) {
      expect(fromDbDate(toDbDate(d))).toBe(d);
      d = addDays(d, 1);
    }
  });

  it("stores UTC midnight", () => {
    expect(toDbDate("2026-03-08").toISOString()).toBe("2026-03-08T00:00:00.000Z");
  });

  it("rejects impossible or malformed dates", () => {
    expect(() => toDbDate("2026-02-30")).toThrow();
    expect(() => toDbDate("2026-13-01")).toThrow();
    expect(() => toDbDate("2026-2-3")).toThrow();
    expect(() => toDbDate("not a date")).toThrow();
  });
});

describe("dayRangeUtc", () => {
  it("is 24 hours on an ordinary day", () => {
    const { start, end } = dayRangeUtc("2026-03-10", "America/Los_Angeles");
    expect(end.getTime() - start.getTime()).toBe(24 * 3600_000);
  });

  it("is 23 hours on the March 2026 spring-forward day in Los Angeles", () => {
    const { start, end } = dayRangeUtc("2026-03-08", "America/Los_Angeles");
    expect(start.toISOString()).toBe("2026-03-08T08:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-09T07:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(23 * 3600_000);
  });

  it("is 25 hours on the November 2026 fall-back day in Los Angeles", () => {
    const { start, end } = dayRangeUtc("2026-11-01", "America/Los_Angeles");
    expect(end.getTime() - start.getTime()).toBe(25 * 3600_000);
  });

  it("matches a fixed offset zone (Manila, UTC+8)", () => {
    const { start, end } = dayRangeUtc("2026-12-07", "Asia/Manila");
    expect(start.toISOString()).toBe("2026-12-06T16:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-07T16:00:00.000Z");
  });
});

describe("monthRange", () => {
  it("handles December", () => {
    expect(monthRange("2026-12-15")).toEqual({ start: "2026-12-01", end: "2027-01-01" });
  });
  it("handles February in a leap and a non-leap year", () => {
    expect(monthRange("2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-03-01" });
    expect(monthRange("2026-02-10")).toEqual({ start: "2026-02-01", end: "2026-03-01" });
  });
});

describe("diffDays", () => {
  it("counts whole calendar days from one date to another", () => {
    expect(diffDays("2026-03-10", "2026-03-10")).toBe(0);
    expect(diffDays("2026-03-11", "2026-03-10")).toBe(1);
    expect(diffDays("2026-03-09", "2026-03-10")).toBe(-1);
    expect(diffDays("2027-01-01", "2026-12-31")).toBe(1);
    expect(diffDays("2026-03-09", "2026-03-07")).toBe(2);
  });
});

describe("zonedTimeToUtc / utcToZoned", () => {
  it("turns a wall-clock time in Manila into the right instant and back", () => {
    const at = zonedTimeToUtc("2026-12-07", 570, "Asia/Manila"); // 09:30 at UTC+8
    expect(at.toISOString()).toBe("2026-12-07T01:30:00.000Z");
    expect(utcToZoned(at, "Asia/Manila")).toEqual({ ymd: "2026-12-07", minutes: 570 });
  });

  it("keeps wall-clock times correct across the spring-forward gap in Los Angeles", () => {
    // 2026-03-08: 02:00 does not exist. 01:30 is PST (UTC-8), 03:30 is PDT (UTC-7).
    expect(zonedTimeToUtc("2026-03-08", 90, "America/Los_Angeles").toISOString()).toBe("2026-03-08T09:30:00.000Z");
    expect(zonedTimeToUtc("2026-03-08", 210, "America/Los_Angeles").toISOString()).toBe("2026-03-08T10:30:00.000Z");
  });

  it("reports the local day for an instant that is the next day in UTC", () => {
    expect(utcToZoned(new Date("2026-12-07T20:00:00Z"), "Asia/Manila")).toEqual({ ymd: "2026-12-08", minutes: 240 });
  });
});

describe("zonedTimeToUtc around clock changes", () => {
  it("moves a time that never happens forward by the jump, never back", () => {
    // New York jumps from 02:00 to 03:00 on 2026-03-08, so 02:30 does not exist: it becomes 03:30 EDT.
    const at = zonedTimeToUtc("2026-03-08", 150, "America/New_York");
    expect(at.toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(utcToZoned(at, "America/New_York")).toEqual({ ymd: "2026-03-08", minutes: 210 });
  });
  it("takes the first of a time that happens twice", () => {
    // New York falls back from 02:00 to 01:00 on 2026-11-01: 01:30 happens in EDT, then again in EST.
    expect(zonedTimeToUtc("2026-11-01", 90, "America/New_York").toISOString()).toBe("2026-11-01T05:30:00.000Z");
    expect(zonedTimeToUtc("2026-11-01", 150, "America/New_York").toISOString()).toBe("2026-11-01T07:30:00.000Z");
  });
  it("round-trips every quarter hour of both change days", () => {
    for (const ymd of ["2026-03-08", "2026-11-01"]) {
      for (let m = 0; m < 1440; m += 15) {
        const back = utcToZoned(zonedTimeToUtc(ymd, m, "America/New_York"), "America/New_York");
        if (ymd === "2026-03-08" && m >= 120 && m < 180) expect(back).toEqual({ ymd, minutes: m + 60 });
        else expect(back).toEqual({ ymd, minutes: m });
      }
    }
  });
  it("starts a day whose midnight is skipped at the first minute that exists", () => {
    // Santiago jumps from 00:00 to 01:00 on 2026-09-06.
    const { start } = dayRangeUtc("2026-09-06", "America/Santiago");
    expect(utcToZoned(start, "America/Santiago")).toEqual({ ymd: "2026-09-06", minutes: 60 });
  });
});
