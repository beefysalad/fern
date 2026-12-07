"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { archiveHabit, createHabit, listHabits, logHabit, reorderHabits, updateHabit } from "@/server/habits";
import { habitActionSchema, habitInputSchema, type HabitAction, type HabitInput } from "@/lib/fern/habit-input";

const idSchema = z.string().min(1).max(128);
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function fetchHabits(today: string) {
  const user = await requireUser();
  return listHabits(user.id, daySchema.parse(today));
}
export async function logHabitDay(habitId: string, ymd: string, action: HabitAction) {
  const user = await requireUser();
  await logHabit(user.id, idSchema.parse(habitId), daySchema.parse(ymd), habitActionSchema.parse(action));
}
export async function addHabit(input: HabitInput) {
  const user = await requireUser();
  // Parse here so a bad request fails before it reaches the database layer.
  habitInputSchema.parse(input);
  return createHabit(user.id, input);
}
export async function editHabit(id: string, input: HabitInput) {
  const user = await requireUser();
  habitInputSchema.parse(input);
  await updateHabit(user.id, idSchema.parse(id), input);
}
export async function hideHabit(id: string) {
  const user = await requireUser();
  await archiveHabit(user.id, idSchema.parse(id));
}
export async function sortHabits(ids: string[]) {
  const user = await requireUser();
  await reorderHabits(user.id, z.array(idSchema).max(1000).parse(ids));
}
