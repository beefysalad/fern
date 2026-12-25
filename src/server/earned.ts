import "server-only";
import { db } from "@/lib/db";
import { fromDbDate, toDbDate } from "@/lib/fern/dates";
import { habitStats, type DayLog, type HabitRule } from "@/lib/fern/habit-rules";

export type Cup = { id: string; name: string; best: number; unit: "days" | "weeks" };
export type Shipped = { id: string; key: string; number: number; title: string; doneAt: string };
export type Earned = { cups: Cup[]; epics: Shipped[] };

/** 30 days in a row, or as many weeks as cover them for a habit that counts weeks. */
const GOAL = { days: 30, weeks: 5 };

/**
 * What a person earned for good. It is worked out from what is already stored: the best streak a habit ever had, also
 * once it ended or the habit was archived, and epics that are done.
 */
export async function getEarned(userId: string, today: string): Promise<Earned> {
  const [habits, epics] = await Promise.all([
    db.habit.findMany({ where: { userId }, include: { logs: { where: { userId, date: { lte: toDbDate(today) } }, orderBy: { date: "asc" } } } }),
    db.ticket.findMany({
      where: { userId, type: "EPIC", status: "DONE", wontDo: false, deletedAt: null, doneAt: { not: null }, project: { userId } },
      select: { id: true, number: true, title: true, doneAt: true, project: { select: { key: true } } },
      orderBy: [{ doneAt: "desc" }, { id: "asc" }],
    }),
  ]);
  const cups = habits.map(({ id, name, schedule, days, weeklyTarget, target, logs }): Cup => {
    const rule: HabitRule = { schedule, days, weeklyTarget, target };
    const { best, streakUnit } = habitStats(rule, new Map(logs.map((log): [string, DayLog] => [fromDbDate(log.date), { status: log.status, amount: log.amount }])), today);
    return { id, name, best, unit: streakUnit };
  });
  const inDays = (cup: Cup) => cup.best * (cup.unit === "weeks" ? 7 : 1);
  return {
    cups: cups.filter((cup) => cup.best >= GOAL[cup.unit]).sort((a, b) => inDays(b) - inDays(a) || a.name.localeCompare(b.name)),
    epics: epics.map(({ project, doneAt, ...epic }) => ({ ...epic, key: project.key, doneAt: doneAt!.toISOString() })),
  };
}
