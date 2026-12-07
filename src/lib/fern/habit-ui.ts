import type { HabitSummary } from "@/server/habits";
import { addDays } from "./dates";
import { mondayOf, weekdayRates, type Cell } from "./habit-rules";
import { fmt } from "./utils";

export const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type WeekCell = { ymd: string; cell: Cell | "future"; isToday: boolean };

/** This Monday-to-Sunday week, one entry per day, built from the habit's 84-day history. */
export function weekCells(cells: Cell[], today: string): WeekCell[] {
  const start = mondayOf(today);
  return Array.from({ length: 7 }, (_, i) => {
    const ymd = addDays(start, i);
    if (ymd > today) return { ymd, cell: "future" as const, isToday: false };
    const index = cells.length - 1 - daysBetween(ymd, today);
    return { ymd, cell: cells[index] ?? "open", isToday: ymd === today };
  });
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);

/** 1250 ml reads as "1.25 L". Everything else is the number and its unit. */
export function formatAmount(amount: number, unit: string | null): string {
  if (unit?.toLowerCase() === "ml" && amount >= 1000) return `${Number((amount / 1000).toFixed(2))} L`;
  return unit ? `${amount} ${unit}` : String(amount);
}

/** "Every day · 2 L goal · 7:00 AM" */
export function scheduleLabel(h: Pick<HabitSummary, "schedule" | "weekdays" | "weeklyTarget" | "target" | "unit" | "timeMinutes">): string {
  const parts: string[] = [];
  if (h.schedule === "DAILY") parts.push("Every day");
  else if (h.schedule === "WEEKDAYS") parts.push("Weekdays");
  else if (h.schedule === "WEEKLY") parts.push(`${h.weeklyTarget} ${h.weeklyTarget === 1 ? "time" : "times"} a week`);
  else parts.push([...h.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_SHORT[(d + 6) % 7]).join(" "));
  if (h.target != null) parts.push(`${formatAmount(h.target, h.unit)} goal`);
  if (h.timeMinutes != null) parts.push(fmt(h.timeMinutes));
  return parts.join(" · ");
}

export const streakLabel = (h: Pick<HabitSummary, "streak" | "streakUnit">) =>
  `${h.streak} ${h.streakUnit === "weeks" ? (h.streak === 1 ? "week" : "weeks") : h.streak === 1 ? "day" : "days"}`;

/** The habit most worth finishing tonight: a daily habit with a streak of 3 or more that is still open. */
export function tonightNudge(habits: HabitSummary[]): { id: string; text: string } | null {
  const atRisk = habits
    .filter((h) => h.schedule !== "WEEKLY" && h.dueToday && !h.doneToday && h.streak >= 3)
    .sort((a, b) => b.streak - a.streak)[0];
  if (!atRisk) return null;
  const left = atRisk.target != null && atRisk.amountToday != null ? atRisk.target - atRisk.amountToday : null;
  const lead = left != null && left > 0 ? `${atRisk.name} is ${formatAmount(left, atRisk.unit)} short.` : `${atRisk.name} is still to do.`;
  return { id: atRisk.id, text: `${lead} Finish it to keep your ${atRisk.streak} ${atRisk.streakUnit === "weeks" ? "week" : "day"} streak going.` };
}

export type WeekdayPattern = { bars: { letter: string; name: string; rate: number | null }[]; weakest: { name: string; missed: number; of: number } | null };

/** Completion by weekday over the last 8 weeks, across habits with scheduled days. The weakest day is only named with at least 4 scheduled check-ins behind it. */
export function weekdayPattern(habits: Pick<HabitSummary, "cells" | "schedule">[], today: string): WeekdayPattern {
  // A flexible "N times a week" habit has no scheduled days, so it says nothing about which weekday is weak.
  const rates = weekdayRates(habits.filter((h) => h.schedule !== "WEEKLY").map((h) => h.cells), today);
  const bars = rates.map((r, i) => ({ letter: DAY_LETTERS[i], name: DAY_NAMES[i], rate: r.rate }));
  let weakest: WeekdayPattern["weakest"] = null, low = 1;
  rates.forEach((r, i) => {
    if (r.rate != null && r.attempted >= 4 && r.rate < low) {
      low = r.rate;
      weakest = { name: DAY_NAMES[i], missed: Math.round(r.attempted * (1 - r.rate)), of: r.attempted };
    }
  });
  return { bars, weakest };
}

/** How this week is going across daily and fixed-day habits. Flexible weekly habits and today's open check-ins are left out. */
export function weekSoFar(habits: Pick<HabitSummary, "cells" | "schedule">[], today: string): { hit: number; of: number; skipped: number; percent: number | null } {
  let hit = 0, of = 0, skipped = 0;
  for (const h of habits) {
    if (h.schedule === "WEEKLY") continue;
    for (const { cell } of weekCells(h.cells, today)) {
      if (cell === "skip") skipped++;
      if (cell === "done") { hit++; of++; } else if (cell === "part" || cell === "miss") of++;
    }
  }
  return { hit, of, skipped, percent: of ? Math.round((hit / of) * 100) : null };
}
