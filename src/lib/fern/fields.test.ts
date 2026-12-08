import { describe, expect, it } from "vitest";
import { fromYmdLocal, inPopup, timeOptions, toYmdLocal } from "./fields";

describe("timeOptions", () => {
  it("lists the day in steps, labelled in 12-hour time", () => {
    const opts = timeOptions(15);
    expect(opts).toHaveLength(96);
    expect(opts[0]).toEqual({ value: 0, label: "12:00 AM" });
    expect(opts[54]).toEqual({ value: 810, label: "1:30 PM" });
  });

  it("keeps a value that is off the grid, in order", () => {
    const opts = timeOptions(30, 7 * 60 + 10);
    expect(opts.map((o) => o.value).slice(14, 17)).toEqual([420, 430, 450]);
  });
});

describe("local dates for the calendar", () => {
  it("round-trips a YYYY-MM-DD through a local Date", () => {
    expect(toYmdLocal(fromYmdLocal("2026-03-08"))).toBe("2026-03-08");
    expect(fromYmdLocal("2026-12-08").getDate()).toBe(8);
  });
});

describe("inPopup", () => {
  const target = (inside: boolean) => ({ target: { closest: (sel: string) => (inside && sel.includes("select-content") ? {} : null) } }) as unknown as Event;
  it("is true for keys pressed inside an open select or popover", () => {
    expect(inPopup(target(true))).toBe(true);
    expect(inPopup(target(false))).toBe(false);
    expect(inPopup({ target: null } as unknown as Event)).toBe(false);
  });
});
