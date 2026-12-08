import "server-only";
import { db } from "@/lib/db";
import { fromDbDate, toDbDate } from "@/lib/fern/dates";

export type TaskStatusValue = "NOT_STARTED" | "IN_PROGRESS" | "DONE";
export const TASK_STATUSES: TaskStatusValue[] = ["NOT_STARTED", "IN_PROGRESS", "DONE"];

export type ServerList = { id: string; name: string; color: string };
export type ServerTask = {
  id: string;
  title: string;
  description: string | null;
  listId: string | null;
  listName: string | null;
  dueDate: string | null; // YYYY-MM-DD
  dueTime: number | null; // minutes after midnight
  done: boolean;
  status: TaskStatusValue;
};
export type TaskInput = { title: string; description?: string; listId?: string; dueDate?: string; dueTime?: number; status?: TaskStatusValue };

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 5000;

type Row = {
  id: string;
  title: string;
  description: string | null;
  listId: string | null;
  list: { name: string } | null;
  dueDate: Date | null;
  dueTime: number | null;
  doneAt: Date | null;
  status: TaskStatusValue;
};

const toServerTask = (r: Row): ServerTask => ({
  id: r.id,
  title: r.title,
  description: r.description,
  listId: r.listId,
  listName: r.list?.name ?? null,
  dueDate: r.dueDate ? fromDbDate(r.dueDate) : null,
  dueTime: r.dueTime,
  done: r.doneAt !== null,
  status: r.status,
});

const include = { list: { select: { name: true } } } as const;

function checkDue(dueDate: string | null | undefined, dueTime: number | null | undefined): void {
  if (dueDate != null) toDbDate(dueDate); // throws on a malformed or impossible date
  if (dueTime != null) {
    if (!Number.isInteger(dueTime) || dueTime < 0 || dueTime > 1439) throw new Error("Invalid time");
    if (dueDate == null) throw new Error("A time needs a date");
  }
}

export async function listLists(userId: string): Promise<ServerList[]> {
  return db.list.findMany({ where: { userId }, select: { id: true, name: true, color: true }, orderBy: { createdAt: "asc" } });
}

export async function listTasks(userId: string): Promise<ServerTask[]> {
  const rows = await db.task.findMany({ where: { userId }, include, orderBy: { createdAt: "desc" } });
  return rows.map(toServerTask);
}

export async function createTask(userId: string, input: TaskInput): Promise<ServerTask> {
  const title = input.title.trim();
  if (!title || title.length > MAX_TITLE) throw new Error("Invalid title");
  const description = input.description?.trim() || null;
  if (description && description.length > MAX_DESCRIPTION) throw new Error("Description is too long");
  checkDue(input.dueDate, input.dueTime);
  if (input.listId && !(await db.list.findFirst({ where: { id: input.listId, userId }, select: { id: true } }))) {
    throw new Error("List not found");
  }
  const row = await db.task.create({
    data: {
      userId,
      title,
      description,
      listId: input.listId ?? null,
      dueDate: input.dueDate ? toDbDate(input.dueDate) : null,
      dueTime: input.dueTime ?? null,
      ...statusData(input.status ?? "NOT_STARTED"),
    },
    include,
  });
  return toServerTask(row);
}

/** The two fields that must always agree: a task is Done exactly when it has a completion time. */
export const statusData = (status: TaskStatusValue, now: Date = new Date()) => ({
  status,
  doneAt: status === "DONE" ? now : null,
});

export async function setTaskStatus(userId: string, taskId: string, status: TaskStatusValue): Promise<void> {
  if (!TASK_STATUSES.includes(status)) throw new Error("Invalid status");
  const data = status === "DONE" ? { status, doneAt: new Date() } : { status, doneAt: null };
  // A task that is already Done keeps its original completion time.
  const where = status === "DONE" ? { id: taskId, userId, NOT: { status: "DONE" as const } } : { id: taskId, userId };
  const { count } = await db.task.updateMany({ where, data });
  if (count !== 1 && !(await db.task.findFirst({ where: { id: taskId, userId }, select: { id: true } }))) throw new Error("Task not found");
}

/** Ticking the checkbox: Done, or back to Not started. */
export async function setTaskDone(userId: string, taskId: string, done: boolean): Promise<void> {
  await setTaskStatus(userId, taskId, done ? "DONE" : "NOT_STARTED");
}

export async function updateTaskDue(
  userId: string,
  taskId: string,
  due: { dueDate: string | null; dueTime: number | null },
): Promise<ServerTask> {
  checkDue(due.dueDate, due.dueTime);
  const { count } = await db.task.updateMany({
    where: { id: taskId, userId },
    data: { dueDate: due.dueDate ? toDbDate(due.dueDate) : null, dueTime: due.dueTime },
  });
  if (count !== 1) throw new Error("Task not found");
  return toServerTask(await db.task.findFirstOrThrow({ where: { id: taskId, userId }, include }));
}

export type TaskEdit = {
  title: string;
  description: string | null;
  dueDate: string | null;
  dueTime: number | null;
  listId: string | null;
  status?: TaskStatusValue;
};

/** Replaces a task's editable fields (title, description, due date and time, list). */
export async function updateTask(userId: string, taskId: string, edit: TaskEdit): Promise<ServerTask> {
  const title = edit.title.trim();
  if (!title || title.length > MAX_TITLE) throw new Error("Invalid title");
  const description = edit.description?.trim() || null;
  if (description && description.length > MAX_DESCRIPTION) throw new Error("Description is too long");
  checkDue(edit.dueDate, edit.dueTime);
  if (edit.listId && !(await db.list.findFirst({ where: { id: edit.listId, userId }, select: { id: true } }))) {
    throw new Error("List not found");
  }
  const { count } = await db.task.updateMany({
    where: { id: taskId, userId },
    data: {
      title,
      description,
      listId: edit.listId,
      dueDate: edit.dueDate ? toDbDate(edit.dueDate) : null,
      dueTime: edit.dueDate ? edit.dueTime : null,
    },
  });
  if (count === 1 && edit.status) await setTaskStatus(userId, taskId, edit.status);
  if (count !== 1) throw new Error("Task not found");
  return toServerTask(await db.task.findFirstOrThrow({ where: { id: taskId, userId }, include }));
}

export async function deleteTask(userId: string, taskId: string): Promise<void> {
  const { count } = await db.task.deleteMany({ where: { id: taskId, userId } });
  if (count !== 1) throw new Error("Task not found");
}
