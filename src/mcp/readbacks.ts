import { db } from "@/lib/db";
import { toDbDate } from "@/lib/fern/dates";
import { isCompleted, type HabitRule } from "@/lib/fern/habit-rules";

/** What one habit's day says now, read from the database after a write. */
export async function habitDayReadback(userId: string, habitId: string, date: string) {
  const habit = await db.habit.findFirstOrThrow({ where: { id: habitId, userId } });
  const log = await db.habitLog.findFirst({ where: { userId, habitId, date: toDbDate(date) } });
  const rule: HabitRule = { schedule: habit.schedule, days: habit.days, weeklyTarget: habit.weeklyTarget, target: habit.target };
  return {
    habitId, date, name: habit.name,
    amount: log?.status === "DONE" ? log.amount : null,
    target: habit.target, unit: habit.unit,
    done: isCompleted(rule, log ? { status: log.status, amount: log.amount } : undefined),
    skipped: log?.status === "SKIPPED",
  };
}
