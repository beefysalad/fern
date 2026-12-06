import { z } from "zod";
import { db } from "@/lib/db";
import { addDays, fromDbDate, toDbDate, todayIn } from "@/lib/fern/dates";
import { getPreferences } from "./preferences";

export type HabitSummary = {
  id: string; name: string; position: number; days: boolean[]; streak: number; best: number;
};

export async function listHabits(userId: string, today: string): Promise<HabitSummary[]> {
  const end = toDbDate(today);
  const habits = await db.habit.findMany({
    where: { userId, archivedAt: null }, orderBy: [{ position: "asc" }, { id: "asc" }],
    include: { logs: { where: { userId, date: { lte: end } }, orderBy: { date: "asc" } } },
  });
  return habits.map((habit) => {
    const dates = habit.logs.map((log) => fromDbDate(log.date));
    const done = new Set(dates);
    let streak = 0, best = 0, run = 0, previous: string | undefined;
    for (const date of dates) {
      run = previous && addDays(previous, 1) === date ? run + 1 : 1;
      best = Math.max(best, run);
      previous = date;
    }
    let cursor = done.has(today) ? today : addDays(today, -1);
    while (done.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
    return { id: habit.id, name: habit.name, position: habit.position,
      days: Array.from({ length: 84 }, (_, i) => done.has(addDays(today, i - 83))), streak, best };
  });
}

export async function toggleHabitDay(userId: string, habitId: string, ymd: string): Promise<void> {
  const date = toDbDate(ymd);
  const { timeZone } = await getPreferences(userId);
  if (ymd > todayIn(timeZone)) throw new Error("Future habit dates are not allowed");
  await db.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Habit" WHERE "id" = ${habitId} AND "userId" = ${userId}
      AND "archivedAt" IS NULL FOR UPDATE
    `;
    if (!owned.length) throw new Error("Habit not found");
    const existing = await tx.habitLog.findFirst({ where: { userId, habitId, date } });
    if (existing) await tx.habitLog.deleteMany({ where: { id: existing.id, userId, habitId } });
    else await tx.habitLog.create({ data: { userId, habitId, date } });
  });
}

export async function createHabit(userId: string, name: string): Promise<{ id: string }> {
  const validName = z.string().trim().min(1).max(200).parse(name);
  return db.$transaction(async (tx) => {
    const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    if (!owned.length) throw new Error("User not found");
    const max = await tx.habit.aggregate({ where: { userId, archivedAt: null }, _max: { position: true } });
    return tx.habit.create({ data: { userId, name: validName, position: (max._max.position ?? -1) + 1 }, select: { id: true } });
  });
}

export async function archiveHabit(userId: string, id: string): Promise<void> {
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
