import { describe, expect, it } from "vitest";
import type { HabitSummary } from "@/server/habits";
import type { Cell } from "./habit-rules";
import { formatAmount, scheduleLabel, streakLabel, tonightNudge, weekCells, weekdayPattern, weekSoFar } from "./habit-ui";

const today = "2026-12-10"; // Thursday
const cellsEnding = (last: Cell[]): Cell[] => [...Array(84 - last.length).fill("rest"), ...last];
const habit = (over: Partial<HabitSummary> = {}): HabitSummary => ({
  id: "h", name: "Water", position: 0, schedule: "DAILY", weekdays: [], weeklyTarget: null, target: null, unit: null, step: null, timeMinutes: null,
  color: "#2383e2", icon: "drop", streak: 0, streakUnit: "days", best: 0, cells: cellsEnding([]), amountToday: null, doneToday: false, skippedToday: false, weekDone: 0, dueToday: true, ...over,
});

describe("weekCells", () => {
  it("lays out Monday to Sunday, marks today, and leaves later days as future", () => {
    const week = weekCells(cellsEnding(["done", "rest", "done", "open"]), today);
    expect(week.map((d) => d.cell)).toEqual(["done", "rest", "done", "open", "future", "future", "future"]);
    expect(week.map((d) => d.isToday)).toEqual([false, false, false, true, false, false, false]);
    expect(week[0].ymd).toBe("2026-12-07");
  });
  it("on a Sunday the whole week is past", () => {
    expect(weekCells(cellsEnding(Array(7).fill("done")), "2026-12-13").map((d) => d.cell)).toEqual(Array(7).fill("done"));
  });
});

describe("labels", () => {
  it("shows large millilitre amounts as litres", () => {
    expect(formatAmount(1250, "ml")).toBe("1.25 L");
    expect(formatAmount(2000, "ml")).toBe("2 L");
    expect(formatAmount(250, "ml")).toBe("250 ml");
    expect(formatAmount(20, "min")).toBe("20 min");
    expect(formatAmount(3, null)).toBe("3");
  });
  it("describes a schedule, goal and time", () => {
    expect(scheduleLabel(habit({ target: 2000, unit: "ml" }))).toBe("Every day · 2 L goal");
    expect(scheduleLabel(habit({ schedule: "WEEKLY", weeklyTarget: 3, timeMinutes: 420 }))).toBe("3 times a week · 7:00 AM");
    expect(scheduleLabel(habit({ schedule: "DAYS", weekdays: [5, 1, 3] }))).toBe("Mon Wed Fri");
    expect(scheduleLabel(habit({ schedule: "WEEKDAYS" }))).toBe("Weekdays");
  });
  it("pluralises streaks in days and weeks", () => {
    expect(streakLabel({ streak: 1, streakUnit: "days" })).toBe("1 day");
    expect(streakLabel({ streak: 9, streakUnit: "weeks" })).toBe("9 weeks");
  });
});

describe("tonightNudge", () => {
  it("picks the open daily habit with the longest streak and says how far short an amount is", () => {
    const nudge = tonightNudge([
      habit({ id: "a", name: "Read", streak: 21 }),
      habit({ id: "b", name: "Water", streak: 12, target: 2000, unit: "ml", amountToday: 1250 }),
    ]);
    expect(nudge).toEqual({ id: "a", text: "Read is still to do. Finish it to keep your 21 day streak going." });
    expect(tonightNudge([habit({ streak: 12, target: 2000, unit: "ml", amountToday: 1250 })])?.text).toBe("Water is 750 ml short. Finish it to keep your 12 day streak going.");
  });
  it("stays quiet for short streaks, finished, skipped, weekly or not-due habits", () => {
    expect(tonightNudge([habit({ streak: 2 })])).toBeNull();
    expect(tonightNudge([habit({ streak: 9, doneToday: true })])).toBeNull();
    expect(tonightNudge([habit({ streak: 9, dueToday: false })])).toBeNull();
    expect(tonightNudge([habit({ streak: 9, schedule: "WEEKLY", streakUnit: "weeks" })])).toBeNull();
  });
});

describe("weekdayPattern", () => {
  it("names the weakest weekday only when there is enough behind it", () => {
    const cells = Array(84).fill("rest") as Cell[];
    for (let w = 1; w <= 6; w++) { cells[83 - 7 * w - 1] = "miss"; cells[83 - 7 * w] = "done"; } // Wed misses, Thu done
    const pattern = weekdayPattern([{ cells, schedule: "DAILY" }], today);
    expect(pattern.bars[2]).toMatchObject({ letter: "W", rate: 0 });
    expect(pattern.weakest).toEqual({ name: "Wednesday", missed: 6, of: 6 });
    expect(weekdayPattern([{ cells: Array(84).fill("rest"), schedule: "DAILY" }], today).weakest).toBeNull();
  });
  it("leaves flexible weekly habits out, so they cannot inflate the rates", () => {
    const daily = Array(84).fill("rest") as Cell[];
    for (let w = 1; w <= 6; w++) daily[83 - 7 * w] = "miss"; // Thursdays missed
    const weekly = Array(84).fill("open") as Cell[];
    for (let w = 1; w <= 6; w++) weekly[83 - 7 * w] = "done"; // always "done", never a counted miss
    const both = weekdayPattern([{ cells: daily, schedule: "DAILY" }, { cells: weekly, schedule: "WEEKLY" }], today);
    expect(both.bars[3].rate).toBe(0);
    expect(both).toEqual(weekdayPattern([{ cells: daily, schedule: "DAILY" }], today));
  });
});

describe("weekSoFar", () => {
  it("counts done against scheduled check-ins this week, ignoring rest days, open days and flexible weekly habits", () => {
    const a = habit({ cells: cellsEnding(["done", "rest", "miss", "open"]) });
    const b = habit({ cells: cellsEnding(["done", "skip", "done", "open"]) });
    const weekly = habit({ schedule: "WEEKLY", cells: cellsEnding(["done", "done", "done", "done"]) });
    expect(weekSoFar([a, b, weekly], today)).toEqual({ hit: 3, of: 4, skipped: 1, percent: 75 });
    expect(weekSoFar([], today)).toEqual({ hit: 0, of: 0, skipped: 0, percent: null });
  });
});
