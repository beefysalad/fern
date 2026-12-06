import { describe, expect, it } from "vitest";
import { parse } from "./utils";

const TODAY = "2026-12-07"; // a Monday

describe("parse (task capture)", () => {
  it.each([
    ["Buy gifts december 25", 18],
    ["Buy gifts dec 25", 18],
    ["Buy gifts Dec. 25th", 18],
    ["Buy gifts 25 dec", 18],
    ["Buy gifts 25th of December", 18],
    ["Buy gifts 12/25", 18],
    ["Dinner dec 7", 0],
  ])("%s -> due in %i days, title without the date", (raw, due) => {
    const r = parse(raw, TODAY);
    expect(r.due).toBe(due);
    expect(r.title).toBe(raw.startsWith("Dinner") ? "Dinner" : "Buy gifts");
  });

  it("rolls a date that has already passed to next year", () => {
    expect(parse("Renew jan 3", TODAY).due).toBe(27); // 2027-01-03
    expect(parse("Tax 12/6", TODAY).due).toBe(364); // 2027-12-06
  });

  it("handles Feb 29 and rejects dates that do not exist", () => {
    expect(parse("Party feb 29", TODAY).due).toBe(449); // 2028-02-29
    const bad = parse("Thing feb 30", TODAY);
    expect(bad.due).toBeNull();
    expect(bad.title).toBe("Thing feb 30");
    expect(parse("Meeting 13/45", TODAY).due).toBeNull();
  });

  it("combines a date with a time", () => {
    expect(parse("Flight dec 25 3pm", TODAY)).toEqual({ title: "Flight", due: 18, time: 900 });
  });

  it("does not mistake ordinary words and numbers for dates", () => {
    expect(parse("Read 20 minutes", TODAY)).toEqual({ title: "Read 20 minutes", due: null, time: null });
    expect(parse("Call mom", TODAY).due).toBeNull();
    expect(parse("Buy 2 marbles", TODAY).due).toBeNull();
  });

  it("keeps day words working, counting weekdays from the given today", () => {
    expect(parse("Gym tomorrow", TODAY).due).toBe(1);
    expect(parse("Gym friday", TODAY).due).toBe(4);
    expect(parse("Gym monday", TODAY).due).toBe(7);
    expect(parse("Gym today 6pm", TODAY)).toEqual({ title: "Gym", due: 0, time: 1080 });
  });

  it("a date beats a weekday word, and the weekday is dropped from the title", () => {
    expect(parse("Party friday dec 25", TODAY)).toMatchObject({ title: "Party", due: 18 });
  });
});
