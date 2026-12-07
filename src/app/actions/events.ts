"use server";

import { after } from "next/server";
import { z } from "zod";
import { linkOf } from "@/server/calendar-sync";
import { afterEventDeleted, afterEventSaved } from "@/server/calendar-sync-runner";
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
  const saved = await saveEvent(user.id, { ...v, startsAt: new Date(v.startsAt), endsAt: new Date(v.endsAt) });
  after(() => afterEventSaved(user.id, saved.id)); // send it to Google once the response is out
  return saved;
}

export async function deleteEventAction(eventId: string): Promise<void> {
  const user = await requireUser();
  const eventUuid = id.parse(eventId);
  const link = await linkOf(user.id, eventUuid);
  await deleteEvent(user.id, eventUuid);
  after(() => afterEventDeleted(user.id, link));
}

export async function blockTimeForTaskAction(taskId: string): Promise<ServerEvent> {
  const user = await requireUser();
  const saved = await blockTimeForTask(user.id, id.parse(taskId));
  after(() => afterEventSaved(user.id, saved.id));
  return saved;
}
