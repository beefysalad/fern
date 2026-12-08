import { describe, expect, it } from "vitest";
import { fromYmdLocal, inPopup, parseTime, timeOptions, toYmdLocal } from "./fields";

describe("parseTime", () => {
  it("reads 12-hour times with am or pm", () => {
    expect(parseTime("1:30 pm")).toBe(13 * 60 + 30);
    expect(parseTime("130p")).toBe(13 * 60 + 30);
    expect(parseTime("12:05 AM")).toBe(5);
    expect(parseTime("12 pm")).toBe(720);
  });
  it("reads 24-hour times", () => {
    expect(parseTime("13:45")).toBe(13 * 60 + 45);
    expect(parseTime("0:00")).toBe(0);
  });
  it("keeps the fallback's half of the day when no am or pm is given", () => {
    expect(parseTime("9", 20 * 60)).toBe(21 * 60);
    expect(parseTime("9", 8 * 60)).toBe(9 * 60);
  });
  it("rejects anything that is not a time", () => {
    for (const t of ["", "abc", "25:00", "9:75", "13 pm", "0 am"]) expect(parseTime(t)).toBeNull();
  });
});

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
