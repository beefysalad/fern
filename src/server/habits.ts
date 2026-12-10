import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { fromDbDate, toDbDate, todayIn } from "@/lib/fern/dates";
import { defaultHabit, habitActionSchema, habitInputSchema, type HabitAction, type HabitInput } from "@/lib/fern/habit-input";
import { habitStats, isCompleted, isScheduled, type Cell, type DayLog, type HabitRule } from "@/lib/fern/habit-rules";
import { getPreferences } from "./preferences";

export type HabitSummary = {
  id: string; name: string; position: number;
  schedule: HabitRule["schedule"]; weekdays: number[]; weeklyTarget: number | null;
  target: number | null; unit: string | null; step: number | null; timeMinutes: number | null; color: string; icon: string;
  streak: number; streakUnit: "days" | "weeks"; best: number;
  /** The last 84 days, oldest first. The final entry is today. */
  cells: Cell[];
  /** Amount logged today, null when nothing is logged. */
  amountToday: number | null;
  doneToday: boolean; skippedToday: boolean; weekDone: number;
  /** Should this habit show in today's list? True for scheduled days, and for weekly habits until their target is met. */
  dueToday: boolean;
};

export async function listHabits(userId: string, today: string): Promise<HabitSummary[]> {
  const end = toDbDate(today);
  const { timeZone } = await getPreferences(userId);
  const habits = await db.habit.findMany({
    where: { userId, archivedAt: null }, orderBy: [{ position: "asc" }, { id: "asc" }],
    include: { logs: { where: { userId, date: { lte: end } }, orderBy: { date: "asc" } } },
  });
  return habits.map((habit) => {
    const rule: HabitRule = { schedule: habit.schedule, days: habit.days, weeklyTarget: habit.weeklyTarget, target: habit.target };
    const logs = new Map<string, DayLog>(habit.logs.map((log) => [fromDbDate(log.date), { status: log.status, amount: log.amount }]));
    // The habit starts the day it was made, or the day of its oldest log if someone filled in earlier days.
    const created = todayIn(timeZone, habit.createdAt), oldestLog = [...logs.keys()].sort()[0];
    const stats = habitStats(rule, logs, today, oldestLog && oldestLog < created ? oldestLog : created);
    const todayLog = logs.get(today);
    const doneToday = isCompleted(rule, todayLog);
    const skippedToday = todayLog?.status === "SKIPPED";
    const dueToday = !skippedToday && (rule.schedule === "WEEKLY" ? doneToday || stats.weekDone < (rule.weeklyTarget ?? 1) : isScheduled(rule, today) || doneToday);
    return {
      id: habit.id, name: habit.name, position: habit.position,
      schedule: habit.schedule, weekdays: habit.days, weeklyTarget: habit.weeklyTarget,
      target: habit.target, unit: habit.unit, step: habit.step, timeMinutes: habit.timeMinutes, color: habit.color, icon: habit.icon,
      streak: stats.streak, streakUnit: stats.streakUnit, best: stats.best, cells: stats.cells,
      amountToday: todayLog?.status === "DONE" ? todayLog.amount : null,
      doneToday, skippedToday, weekDone: stats.weekDone, dueToday,
    };
  });
}

/** Changes what a day says: toggle it done, set it done (a no-op if already done), add an amount, or skip it. Locks the habit row so rapid taps serialize. */
export async function logHabit(userId: string, habitId: string, ymd: string, action: HabitAction): Promise<void> {
  const act = habitActionSchema.parse(action);
  const date = toDbDate(ymd);
  const { timeZone } = await getPreferences(userId);
  if (ymd > todayIn(timeZone)) throw new Error("Future habit dates are not allowed");
  await db.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Habit" WHERE "id" = ${habitId} AND "userId" = ${userId}
      AND "archivedAt" IS NULL FOR UPDATE
    `;
    if (!owned.length) throw new Error("Habit not found");
    const habit = await tx.habit.findFirstOrThrow({ where: { id: habitId, userId } });
    const existing = await tx.habitLog.findFirst({ where: { userId, habitId, date } });
    const rule: HabitRule = { schedule: habit.schedule, days: habit.days, weeklyTarget: habit.weeklyTarget, target: habit.target };
    const remove = () => tx.habitLog.deleteMany({ where: { id: existing!.id, userId, habitId } });
    const write = (data: { status: "DONE" | "SKIPPED"; amount: number | null }) => existing
      ? tx.habitLog.updateMany({ where: { id: existing.id, userId, habitId }, data })
      : tx.habitLog.create({ data: { userId, habitId, date, ...data } });

    if (act.type === "skip") {
      if (existing?.status === "SKIPPED") await remove();
      else await write({ status: "SKIPPED", amount: null });
    } else if (act.type === "open") {
      if (existing) await remove();
    } else if (act.type === "skip-set") {
      if (existing?.status !== "SKIPPED") await write({ status: "SKIPPED", amount: null });
    } else if (act.type === "done") {
      // Idempotent: a day that already meets its target is left alone; anything else (empty, partial, skipped) becomes done at the target.
      if (!(existing && isCompleted(rule, existing))) await write({ status: "DONE", amount: habit.target });
    } else if (act.type === "toggle") {
      if (existing && isCompleted(rule, existing)) await remove();
      else await write({ status: "DONE", amount: habit.target });
    } else {
      if (habit.target == null) throw new Error("This habit has no amount to add to");
      if (act.refuseIfSkipped && existing?.status === "SKIPPED") throw new Error("That day is skipped; reopen it with done false first.");
      const current = existing?.status === "DONE" ? existing.amount ?? (isCompleted(rule, existing) ? habit.target : 0) : 0;
      const next = Math.max(0, current + act.amount);
      if (next === 0) { if (existing) await remove(); }
      else await write({ status: "DONE", amount: next });
    }
  });
}

/** The original tap-a-day behaviour, kept for callers that only know about check-offs. */
export const toggleHabitDay = (userId: string, habitId: string, ymd: string) => logHabit(userId, habitId, ymd, { type: "toggle" });

export async function createHabit(userId: string, input: string | HabitInput): Promise<{ id: string }> {
  const habit = habitInputSchema.parse(typeof input === "string" ? defaultHabit(input) : input);
  return db.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    if (!owned.length) throw new Error("User not found");
    const max = await tx.habit.aggregate({ where: { userId, archivedAt: null }, _max: { position: true } });
    return tx.habit.create({ data: { userId, ...habit, position: (max._max.position ?? -1) + 1 }, select: { id: true } });
  });
}

export async function updateHabit(userId: string, id: string, input: HabitInput): Promise<void> {
  const habit = habitInputSchema.parse(input);
  const result = await db.habit.updateMany({ where: { id, userId, archivedAt: null }, data: habit });
  if (result.count !== 1) throw new Error("Habit not found");
}

export async function archiveHabit(userId: string, id: string): Promise<void> {
  z.string().min(1).parse(id);
  const result = await db.habit.updateMany({ where: { id, userId, archivedAt: null }, data: { archivedAt: new Date() } });
  if (result.count !== 1) throw new Error("Habit not found");
}

export async function reorderHabits(userId: string, ids: string[]): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    const owned = await tx.habit.findMany({ where: { userId, archivedAt: null }, select: { id: true } });
    if (ids.length !== owned.length || new Set(ids).size !== ids.length || owned.some((h) => !ids.includes(h.id))) {
      throw new Error("Invalid habit order");
    }
    for (const [position, id] of ids.entries()) {
      await tx.habit.updateMany({ where: { id, userId, archivedAt: null }, data: { position } });
    }
  });
}
