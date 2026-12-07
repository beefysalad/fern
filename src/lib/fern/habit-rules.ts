import { addDays, toDbDate } from "./dates";

export type HabitScheduleKind = "DAILY" | "WEEKDAYS" | "DAYS" | "WEEKLY";
export type HabitRule = { schedule: HabitScheduleKind; days: number[]; weeklyTarget: number | null; target: number | null };
export type DayLog = { status: "DONE" | "SKIPPED"; amount: number | null };
/** What one past day looked like. rest = not scheduled, open = flexible weekly habit or today still to do. */
export type Cell = "done" | "part" | "skip" | "rest" | "miss" | "open";

export const HISTORY_DAYS = 84;
const SCAN_LIMIT = 4000;

/** 0 = Sunday to 6 = Saturday, from the calendar date alone. */
export const weekdayOf = (ymd: string) => toDbDate(ymd).getUTCDay();
/** The Monday that starts the week containing `ymd`. */
export const mondayOf = (ymd: string) => addDays(ymd, -((weekdayOf(ymd) + 6) % 7));

/** Is the habit scheduled on this day? A weekly "N times" habit is open on any day, so it is never due on a fixed one. */
export function isScheduled(rule: HabitRule, ymd: string): boolean {
  const dow = weekdayOf(ymd);
  switch (rule.schedule) {
    case "DAILY": return true;
    case "WEEKDAYS": return dow >= 1 && dow <= 5;
    case "DAYS": return rule.days.includes(dow);
    case "WEEKLY": return false;
  }
}

/** A log counts as done unless it is a skip or an amount short of the target. A log with no amount is a plain check-off. */
export function isCompleted(rule: HabitRule, log: DayLog | undefined): boolean {
  if (!log || log.status !== "DONE") return false;
  return rule.target == null || log.amount == null || log.amount >= rule.target;
}
export function isPartial(rule: HabitRule, log: DayLog | undefined): boolean {
  return !!log && log.status === "DONE" && rule.target != null && log.amount != null && log.amount > 0 && log.amount < rule.target;
}

function cellFor(rule: HabitRule, log: DayLog | undefined, ymd: string, today: string, startsOn?: string): Cell {
  if (log?.status === "SKIPPED") return "skip";
  if (isCompleted(rule, log)) return "done";
  if (isPartial(rule, log)) return ymd < today || rule.schedule !== "WEEKLY" ? "part" : "open";
  // Days before the habit existed are not misses.
  if (startsOn && ymd < startsOn) return "rest";
  if (rule.schedule === "WEEKLY") return "open";
  if (!isScheduled(rule, ymd)) return "rest";
  return ymd < today ? "miss" : "open";
}

export type HabitStats = {
  streak: number;
  best: number;
  streakUnit: "days" | "weeks";
  /** Oldest first, the last entry is today. */
  cells: Cell[];
  /** Days completed in the current Monday to Sunday week. */
  weekDone: number;
};

/**
 * Streaks count scheduled days in a row. Rest days and skips never break one, and a day still to do today neither
 * breaks nor adds to it. A weekly "N times" habit counts whole weeks that hit their target.
 */
export function habitStats(rule: HabitRule, logs: Map<string, DayLog>, today: string, startsOn?: string): HabitStats {
  const cells = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const ymd = addDays(today, i - (HISTORY_DAYS - 1));
    return cellFor(rule, logs.get(ymd), ymd, today, startsOn);
  });
  const weekStart = mondayOf(today);
  let weekDone = 0;
  for (let d = weekStart; d <= today; d = addDays(d, 1)) if (isCompleted(rule, logs.get(d))) weekDone++;

  const earliest = [...logs.keys()].sort()[0];
  let streak = 0, best = 0;
  if (earliest) {
    if (rule.schedule === "WEEKLY") {
      const goal = rule.weeklyTarget ?? 1;
      let run = 0;
      for (let week = mondayOf(earliest), n = 0; week <= weekStart && n < SCAN_LIMIT; week = addDays(week, 7), n++) {
        let count = 0;
        for (let i = 0; i < 7; i++) {
          const day = addDays(week, i);
          if (day <= today && isCompleted(rule, logs.get(day))) count++;
        }
        if (count >= goal) { run++; best = Math.max(best, run); }
        else if (week < weekStart) run = 0;
      }
      streak = run;
    } else {
      let run = 0;
      for (let d = earliest, n = 0; d <= today && n < SCAN_LIMIT; d = addDays(d, 1), n++) {
        const log = logs.get(d);
        if (log?.status === "SKIPPED") continue;
        if (isCompleted(rule, log)) { run++; best = Math.max(best, run); }
        else if (isScheduled(rule, d) && d < today) run = 0;
      }
      streak = run;
    }
  }
  return { streak, best, streakUnit: rule.schedule === "WEEKLY" ? "weeks" : "days", cells, weekDone };
}

/** Monday-first completion rate for each weekday over the 8 weeks before today, across all habits. */
export function weekdayRates(allCells: Cell[][], today: string): { rate: number | null; attempted: number }[] {
  const hits = Array(7).fill(0), tries = Array(7).fill(0);
  for (const cells of allCells) {
    for (let i = HISTORY_DAYS - 56 - 1; i < HISTORY_DAYS - 1; i++) {
      const cell = cells[i];
      if (cell !== "done" && cell !== "part" && cell !== "miss") continue;
      const slot = (weekdayOf(addDays(today, i - (HISTORY_DAYS - 1))) + 6) % 7;
      tries[slot]++;
      if (cell === "done") hits[slot]++;
    }
  }
  return hits.map((h, i) => ({ rate: tries[i] ? h / tries[i] : null, attempted: tries[i] }));
}
