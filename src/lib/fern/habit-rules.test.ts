import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { habitStats, isScheduled, mondayOf, weekdayOf, weekdayRates, type DayLog, type HabitRule } from "./habit-rules";

const today = "2026-12-10"; // A Thursday.
const daily: HabitRule = { schedule: "DAILY", days: [], weeklyTarget: null, target: null };
const done: DayLog = { status: "DONE", amount: null };
const logsOf = (offsets: number[], log: DayLog = done) => new Map(offsets.map((n) => [addDays(today, n), log] as const));

describe("calendar helpers", () => {
  it("finds weekdays and the Monday of a week", () => {
    expect(weekdayOf(today)).toBe(4);
    expect(mondayOf(today)).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // Sunday belongs to the week that started Monday.
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
  it("schedules weekdays, chosen days and nothing fixed for weekly habits", () => {
    const weekdays: HabitRule = { ...daily, schedule: "WEEKDAYS" };
    expect([0, 1, 2, 3].map((n) => isScheduled(weekdays, addDays(today, n)))).toEqual([true, true, false, false]);
    expect(isScheduled({ ...daily, schedule: "DAYS", days: [1, 3] }, "2026-12-09")).toBe(true);
    expect(isScheduled({ ...daily, schedule: "DAYS", days: [1, 3] }, today)).toBe(false);
    expect(isScheduled({ ...daily, schedule: "WEEKLY", weeklyTarget: 3 }, today)).toBe(false);
  });
});

describe("daily streaks", () => {
  it("counts back from yesterday while today is still to do, then includes today", () => {
    expect(habitStats(daily, logsOf([-3, -2, -1]), today)).toMatchObject({ streak: 3, best: 3, streakUnit: "days" });
    expect(habitStats(daily, logsOf([-3, -2, -1, 0]), today).streak).toBe(4);
  });
  it("breaks on a missed scheduled day but remembers the best run", () => {
    const stats = habitStats(daily, logsOf([-8, -7, -6, -5, -3, -2]), today);
    expect(stats.best).toBe(4);
    expect(stats.streak).toBe(0); // yesterday was missed
  });
  it("keeps a run older than the 84-day window in best", () => {
    const stats = habitStats(daily, logsOf(Array.from({ length: 90 }, (_, i) => i - 100)), today);
    expect(stats).toMatchObject({ best: 90, streak: 0 });
    expect(stats.cells).toHaveLength(84);
  });
  it("a skipped day does not break the streak or add to it", () => {
    const logs = logsOf([-3, -1]);
    logs.set(addDays(today, -2), { status: "SKIPPED", amount: null });
    expect(habitStats(daily, logs, today).streak).toBe(2);
  });
  it("rest days between scheduled days never break a streak", () => {
    const weekdays: HabitRule = { ...daily, schedule: "WEEKDAYS" };
    // Fri Dec 4, then Mon Dec 7 to Wed Dec 9. Sat and Sun are rest days.
    const stats = habitStats(weekdays, logsOf([-6, -3, -2, -1]), today);
    expect(stats.streak).toBe(4);
    expect(stats.cells.at(-6)).toBe("rest");
  });
});

describe("amount habits", () => {
  const water: HabitRule = { ...daily, target: 2000 };
  it("only a full amount counts, and a short day is a partial that breaks the streak", () => {
    const logs = new Map<string, DayLog>([
      [addDays(today, -3), { status: "DONE", amount: 2000 }],
      [addDays(today, -2), { status: "DONE", amount: 2500 }],
      [addDays(today, -1), { status: "DONE", amount: 1500 }],
      [today, { status: "DONE", amount: 1250 }],
    ]);
    const stats = habitStats(water, logs, today);
    expect(stats.streak).toBe(0);
    expect(stats.cells.slice(-4)).toEqual(["done", "done", "part", "part"]);
  });
  it("treats an old amount-less log as done after a habit gains a target", () => {
    expect(habitStats(water, logsOf([-2, -1]), today).streak).toBe(2);
  });
});

describe("weekly habits", () => {
  const gym: HabitRule = { schedule: "WEEKLY", days: [], weeklyTarget: 3, target: null };
  it("counts whole weeks that reached the target and ignores the week in progress", () => {
    // Weeks starting Nov 23 and Nov 30 hit 3; this week (Dec 7) has 1 so far.
    const logs = logsOf([-17, -15, -13, -10, -9, -8, -3]);
    const stats = habitStats(gym, logs, today);
    expect(stats).toMatchObject({ streak: 2, best: 2, streakUnit: "weeks", weekDone: 1 });
  });
  it("a past week short of the target resets the streak", () => {
    expect(habitStats(gym, logsOf([-10, -9, -8, -3]), today).streak).toBe(1);
    expect(habitStats(gym, logsOf([-10, -9, -3, -2]), today)).toMatchObject({ streak: 0, best: 0, weekDone: 2 });
  });
  it("does not mark days missed", () => {
    expect(habitStats(gym, logsOf([-3]), today).cells.slice(-4)).toEqual(["done", "open", "open", "open"]);
  });
  it("reaching the target this week counts it immediately", () => {
    expect(habitStats(gym, logsOf([-3, -2, 0]), today).streak).toBe(1);
  });
});

describe("weekdayRates", () => {
  it("rates each weekday across habits, Monday first, ignoring rest days and skips", () => {
    const cells = Array(84).fill("rest") as ("done" | "miss" | "rest")[];
    // Wednesdays (index of Dec 9 is 82) miss, Thursdays done. Walk back in weeks.
    for (let w = 0; w < 6; w++) { cells[82 - 7 * w] = "miss"; cells[81 - 7 * w - 0] = "rest"; }
    for (let w = 1; w < 6; w++) cells[83 - 7 * w] = "done";
    const rates = weekdayRates([cells], today);
    expect(rates[2]).toMatchObject({ rate: 0, attempted: 6 });
    expect(rates[3]).toMatchObject({ rate: 1, attempted: 5 });
    expect(rates[0]).toEqual({ rate: null, attempted: 0 });
  });
});

describe("a habit that was just created", () => {
  const daily: HabitRule = { schedule: "DAILY", days: [], weeklyTarget: null, target: null };
  it("does not count the days before it existed as misses", () => {
    const stats = habitStats(daily, new Map(), today, addDays(today, -2));
    expect(stats.cells.slice(0, 81).every((c) => c === "rest")).toBe(true);
    expect(stats.cells.slice(81, 83)).toEqual(["miss", "miss"]);
    expect(stats.cells[83]).toBe("open");
    expect(weekdayRates([stats.cells], today).reduce((n, r) => n + r.attempted, 0)).toBe(2);
  });
  it("still shows an earlier day that was logged by hand", () => {
    const logs = new Map<string, DayLog>([[addDays(today, -10), { status: "DONE", amount: null }]]);
    expect(habitStats(daily, logs, today, addDays(today, -2)).cells[73]).toBe("done");
  });
});
