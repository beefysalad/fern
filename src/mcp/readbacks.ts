import { db } from "@/lib/db";
import { fromDbDate, toDbDate } from "@/lib/fern/dates";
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

const hhmmOf = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** What one task looks like now, read from the database after a write. */
export async function taskReadback(userId: string, taskId: string) {
  const t = await db.task.findFirstOrThrow({ where: { id: taskId, userId } });
  return {
    id: t.id, title: t.title, status: t.status,
    dueDate: t.dueDate ? fromDbDate(t.dueDate) : null,
    dueTime: t.dueTime === null ? null : hhmmOf(t.dueTime),
    listId: t.listId,
  };
}
