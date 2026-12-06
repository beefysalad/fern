"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { archiveHabit, createHabit, listHabits, reorderHabits, toggleHabitDay } from "@/server/habits";

const idSchema = z.string().min(1).max(128);
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function fetchHabits(today: string) {
  const user = await requireUser();
  return listHabits(user.id, daySchema.parse(today));
}
export async function toggleHabit(habitId: string, ymd: string) {
  const user = await requireUser();
  await toggleHabitDay(user.id, idSchema.parse(habitId), daySchema.parse(ymd));
}
export async function addHabit(name: string) {
  const user = await requireUser();
  return createHabit(user.id, z.string().trim().min(1).max(200).parse(name));
}
export async function hideHabit(id: string) {
  const user = await requireUser();
  await archiveHabit(user.id, idSchema.parse(id));
}
export async function sortHabits(ids: string[]) {
  const user = await requireUser();
  await reorderHabits(user.id, z.array(idSchema).max(1000).parse(ids));
}
