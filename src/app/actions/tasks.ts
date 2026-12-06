"use server";

import { z } from "zod";
import { requireUser } from "@/server/session";
import { createTask, deleteTask, setTaskDone, updateTask, updateTaskDue, type ServerTask } from "@/server/tasks";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().uuid();

const createSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional(),
  listId: z.string().uuid().optional(),
  dueDate: ymd.optional(),
  dueTime: z.number().int().min(0).max(1439).optional(),
});
const editSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(5000).nullable(),
  dueDate: ymd.nullable(),
  dueTime: z.number().int().min(0).max(1439).nullable(),
  listId: z.string().uuid().nullable(),
});
const dueSchema = z.object({ dueDate: ymd.nullable(), dueTime: z.number().int().min(0).max(1439).nullable() });

export async function createTaskAction(input: z.input<typeof createSchema>): Promise<ServerTask> {
  const user = await requireUser();
  return createTask(user.id, createSchema.parse(input));
}

export async function setTaskDoneAction(taskId: string, done: boolean): Promise<void> {
  const user = await requireUser();
  await setTaskDone(user.id, id.parse(taskId), z.boolean().parse(done));
}

export async function updateTaskDueAction(taskId: string, due: z.input<typeof dueSchema>): Promise<ServerTask> {
  const user = await requireUser();
  return updateTaskDue(user.id, id.parse(taskId), dueSchema.parse(due));
}

export async function deleteTaskAction(taskId: string): Promise<void> {
  const user = await requireUser();
  await deleteTask(user.id, id.parse(taskId));
}

export async function updateTaskAction(taskId: string, edit: z.input<typeof editSchema>): Promise<ServerTask> {
  const user = await requireUser();
  return updateTask(user.id, id.parse(taskId), editSchema.parse(edit));
}
