import { describe, expect, it } from "vitest";
import { parseQuickAdd, quickDay, quickTimes } from "./quick-add";

// Sunday, December 20, 2026, 1:30 PM.
const NOW = { ymd: "2026-12-20", minutes: 13 * 60 + 30 };
const read = (text: string, now = NOW) => parseQuickAdd(text, now);
const at = (h: number, m = 0) => h * 60 + m;
const plain = (title: string) => ({ title, date: null, time: null, dur: null, list: null });

describe("parseQuickAdd", () => {
  it("picks out the day and the time", () => {
    expect(read("call mom tomorrow 6pm")).toEqual({ title: "Call mom", date: "2026-12-21", time: at(18), dur: null, list: null });
    expect(read("tomorrow at 6 PM call mom")).toMatchObject({ title: "Call mom", date: "2026-12-21", time: at(18) });
    expect(read("movie tonight 8:15pm")).toMatchObject({ title: "Movie", date: "2026-12-20", time: at(20, 15) });
  });

  it.each([
    ["pay rent today", "2026-12-20"],
    ["pay rent tmrw", "2026-12-21"],
    ["pay rent in 3 days", "2026-12-23"],
    ["pay rent in 2 weeks", "2027-01-03"],
    ["pay rent by friday", "2026-12-25"],
    ["pay rent this fri", "2026-12-25"],
    ["pay rent sunday", "2026-12-27"], // never today: "sunday" typed on a Sunday is next week's
    ["pay rent next fri", "2026-12-25"], // weeks start on Monday, so next week starts tomorrow
    ["pay rent next sunday", "2026-12-27"],
    ["pay rent Dec 28", "2026-12-28"],
    ["pay rent 28th December", "2026-12-28"],
    ["pay rent on jan 5", "2027-01-05"], // already gone this year
    ["pay rent jan 5 2028", "2028-01-05"],
    ["pay rent 2026-12-31", "2026-12-31"],
  ])("reads the day in %s", (text, date) => {
    expect(read(text)).toMatchObject({ title: "Pay rent", date });
  });

  it("counts next week from a midweek day", () => {
    const wed = { ymd: "2026-12-23", minutes: 600 };
    expect(read("gym fri", wed).date).toBe("2026-12-25");
    expect(read("gym next fri", wed).date).toBe("2027-01-01");
    expect(read("gym next mon", wed).date).toBe("2026-12-28");
  });

  it.each([
    ["x 18:00", at(18)],
    ["x 6:30 pm", at(18, 30)],
    ["x noon", at(12)],
    ["x 12am", 0],
    ["x 12pm", at(12)],
    ["x 4:30", at(16, 30)], // nobody means 4:30 in the morning
    ["x 04:30", at(4, 30)],
    ["x 9:30", at(9, 30)],
  ])("reads the time in %s", (text, time) => {
    expect(read(text)).toMatchObject({ title: "X", time });
  });

  it("puts a time with no day on today, or tomorrow once it has passed", () => {
    expect(read("gym 6pm").date).toBe("2026-12-20");
    expect(read("gym 9am").date).toBe("2026-12-21");
    expect(read("gym 1:30pm").date).toBe("2026-12-21");
    expect(read("gym today 9am").date).toBe("2026-12-20"); // said today, so today it is
    expect(read("gym 9am", { ymd: "2026-12-31", minutes: at(10) }).date).toBe("2027-01-01");
  });

  it.each([
    ["dentist fri 2-3pm", at(14), 60],
    ["dentist fri from 2 to 3:30pm", at(14), 90],
    ["dentist fri 11-1pm", at(11), 120],
    ["dentist fri 2pm - 3pm", at(14), 60],
    ["dentist fri 2pm-3", at(14), 60],
    ["dentist fri 14:00-15:15", at(14), 75],
    ["dentist fri 6:00-7:00", at(18), 60], // never 6 in the evening until 7 in the morning
    ["dentist fri 5:30-7:30", at(17, 30), 120],
    ["dentist fri 9:30-1:00", at(9, 30), 210],
    ["dentist fri 10:00-12:30", at(10), 150],
    ["dentist fri 22:00-06:00", at(22), 480],
    ["dentist fri 14:00-10:00", at(14), 1200], // a 24-hour start means a 24-hour end
    ["dentist fri 14:00-2:30", at(14), 30],
    ["dentist fri 09:00-12:00", at(9), 180],
    ["dentist fri 11am-1", at(11), 120],
    ["dentist fri 2pm to 3", at(14), 60],
    ["dentist 2pm to 3 on fri", at(14), 60],
    ["dentist 2pm to 3:30 dec 25", at(14), 90],
    ["dentist fri 11pm-1am", at(23), 120],
    ["dentist fri 2pm for 45m", at(14), 45],
    ["dentist fri 2pm for 2 hours", at(14), 120],
  ])("reads the length in %s", (text, time, dur) => {
    expect(read(text)).toEqual({ title: "Dentist", date: "2026-12-25", time, dur, list: null });
  });

  it("reads one of the four lists, and leaves any other tag alone", () => {
    expect(read("submit report monday #work")).toMatchObject({ title: "Submit report", list: "Work", date: "2026-12-21" });
    expect(read("#Home fix the tap")).toMatchObject({ title: "Fix the tap", list: "Home" });
    expect(read("plan #worktrip")).toEqual(plain("Plan #worktrip"));
  });

  it.each([
    "Buy 6 eggs", "Pay 12/5 bill", "Read for 2 hours", "Trip 2026-02-30", "Call at 25:00", "Party Feb 30", "Market 5 stalls",
    "May the fourth", "Submit report 31 April 6pm", "Trip 2027-02-29 at 8am", "Rent on 2026-02-30 6pm", "Meeting 3pm to 3pm",
    "Meeting fri 3pm to 3pm", "Meeting tomorrow 2-2pm", "Meeting tomorrow 2pm to 25", "Meeting 3pm to 25pm", "Meeting 25:00-26:00", "Buy sun cream", "Update sat nav", "Review fri's notes", "Meet room 14", "Monday.com setup",
  ])("leaves %s as it is", (text) => {
    expect(read(text)).toEqual(plain(text));
  });

  it("reads a short weekend day at the end or after a joining word", () => {
    expect(read("brunch sat")).toMatchObject({ title: "Brunch", date: "2026-12-26" });
    expect(read("brunch sat 11am")).toMatchObject({ title: "Brunch", date: "2026-12-26", time: at(11) });
    expect(read("on sat brunch")).toMatchObject({ title: "Brunch", date: "2026-12-26" });
  });

  it("does not take a number of people for an end time", () => {
    expect(read("dinner 6pm to 5 people")).toMatchObject({ title: "Dinner to 5 people", time: at(18), dur: null });
  });

  it("tidies the title without spoiling names", () => {
    expect(read("call mom, tomorrow").title).toBe("Call mom");
    expect(read("iPhone repair tomorrow").title).toBe("iPhone repair");
    expect(read("  call   mom  ").title).toBe("Call mom");
    expect(read("tomorrow 6pm")).toMatchObject({ title: "Tomorrow 6pm", date: "2026-12-21", time: at(18) });
    expect(read("")).toEqual(plain(""));
  });
});

describe("quick add labels", () => {
  it("names the day", () => {
    expect(quickDay("2026-12-20", NOW.ymd)).toBe("Today");
    expect(quickDay("2026-12-21", NOW.ymd)).toBe("Tomorrow, Mon, Dec 21");
    expect(quickDay("2026-12-25", NOW.ymd)).toBe("Fri, Dec 25");
    expect(quickDay("2027-01-05", NOW.ymd)).toBe("Tue, Jan 5, 2027");
  });
  it("names the start and end, past midnight too", () => {
    expect(quickTimes(at(14), 60)).toBe("2:00 PM to 3:00 PM");
    expect(quickTimes(at(23), 120)).toBe("11:00 PM to 1:00 AM next day");
    expect(quickTimes(at(23), 60)).toBe("11:00 PM to 12:00 AM");
  });
});
