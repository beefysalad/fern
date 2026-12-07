"use server";

import { z } from "zod";
import { blockTimeForTask, deleteEvent, saveEvent, type ServerEvent } from "@/server/events";
import { requireUser } from "@/server/session";

const id = z.string().uuid();
const saveSchema = z.object({
  id: id.optional(),
  title: z.string().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  kind: z.enum(["MEETING", "FOCUS", "PERSONAL"]),
  taskId: id.nullable().optional(),
  url: z.string().max(2000).nullable().optional(),
  repeat: z.enum(["NONE", "DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"]).optional(),
  repeatUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function saveEventAction(input: z.input<typeof saveSchema>): Promise<ServerEvent> {
  const user = await requireUser();
  const v = saveSchema.parse(input);
  return saveEvent(user.id, { ...v, startsAt: new Date(v.startsAt), endsAt: new Date(v.endsAt) });
}

export async function deleteEventAction(eventId: string): Promise<void> {
  const user = await requireUser();
  await deleteEvent(user.id, id.parse(eventId));
}

export async function blockTimeForTaskAction(taskId: string): Promise<ServerEvent> {
  const user = await requireUser();
  return blockTimeForTask(user.id, id.parse(taskId));
}
