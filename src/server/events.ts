import { db } from "@/lib/db";
import { dayRangeUtc, todayIn, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";

export type EventKindValue = "MEETING" | "FOCUS" | "PERSONAL";
export type ServerEvent = {
  id: string;
  title: string;
  startsAt: string; // ISO instant
  endsAt: string; // ISO instant
  kind: EventKindValue;
  taskId: string | null;
};
export type EventInput = { id?: string; title: string; startsAt: Date; endsAt: Date; kind: EventKindValue; taskId?: string | null };

const KINDS: EventKindValue[] = ["MEETING", "FOCUS", "PERSONAL"];
const MAX_TITLE = 200;
const MAX_LENGTH_MS = 24 * 3600_000;
const SLOT_MINUTES = 30;
const DAY_START = 8 * 60;
const DAY_END = 19 * 60;

type Row = { id: string; title: string; startsAt: Date; endsAt: Date; kind: EventKindValue; taskId: string | null };

const toServerEvent = (r: Row): ServerEvent => ({
  id: r.id,
  title: r.title,
  startsAt: r.startsAt.toISOString(),
  endsAt: r.endsAt.toISOString(),
  kind: r.kind,
  taskId: r.taskId,
});

/** Events that overlap [from, to): they start before `to` and end after `from`. */
export async function listEvents(userId: string, range: { from: Date; to: Date }): Promise<ServerEvent[]> {
  const rows = await db.event.findMany({
    where: { userId, startsAt: { lt: range.to }, endsAt: { gt: range.from } },
    orderBy: { startsAt: "asc" },
  });
  return rows.map(toServerEvent);
}

export async function saveEvent(userId: string, input: EventInput): Promise<ServerEvent> {
  const title = input.title.trim();
  if (!title || title.length > MAX_TITLE) throw new Error("Invalid title");
  if (!KINDS.includes(input.kind)) throw new Error("Invalid kind");
  const { startsAt, endsAt } = input;
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new Error("Invalid date");
  if (endsAt.getTime() <= startsAt.getTime()) throw new Error("An event must end after it starts");
  if (endsAt.getTime() - startsAt.getTime() > MAX_LENGTH_MS) throw new Error("An event can be at most 24 hours long");
  if (input.taskId && !(await db.task.findFirst({ where: { id: input.taskId, userId }, select: { id: true } }))) {
    throw new Error("Task not found");
  }
  const data = { title, startsAt, endsAt, kind: input.kind, taskId: input.taskId ?? null };
  if (!input.id) return toServerEvent(await db.event.create({ data: { ...data, userId } }));
  const { count } = await db.event.updateMany({ where: { id: input.id, userId }, data });
  if (count !== 1) throw new Error("Event not found");
  return toServerEvent(await db.event.findFirstOrThrow({ where: { id: input.id, userId } }));
}

export async function deleteEvent(userId: string, eventId: string): Promise<void> {
  const { count } = await db.event.deleteMany({ where: { id: eventId, userId } });
  if (count !== 1) throw new Error("Event not found");
}

/**
 * Blocks the next free 30-minute slot today (8:00 to 19:00 in the user's time zone) for a task
 * and links the event to it.
 */
export async function blockTimeForTask(userId: string, taskId: string, now: Date = new Date()): Promise<ServerEvent> {
  const task = await db.task.findFirst({ where: { id: taskId, userId }, select: { id: true, title: true } });
  if (!task) throw new Error("Task not found");
  const { timeZone } = await db.preference.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } });

  const today = todayIn(timeZone, now);
  const { start: dayStart, end: dayEnd } = dayRangeUtc(today, timeZone);
  const busy = await listEvents(userId, { from: dayStart, to: dayEnd });
  const taken = busy.map((e) => ({ s: Date.parse(e.startsAt), e: Date.parse(e.endsAt) }));

  const nowMinutes = utcToZoned(now, timeZone).minutes;
  for (let t = Math.max(DAY_START, Math.ceil(nowMinutes / SLOT_MINUTES) * SLOT_MINUTES); t < DAY_END; t += SLOT_MINUTES) {
    const startsAt = zonedTimeToUtc(today, t, timeZone);
    const endsAt = zonedTimeToUtc(today, t + SLOT_MINUTES, timeZone);
    if (taken.some((x) => startsAt.getTime() < x.e && endsAt.getTime() > x.s)) continue;
    return saveEvent(userId, { title: ("Focus: " + task.title).slice(0, MAX_TITLE), startsAt, endsAt, kind: "FOCUS", taskId: task.id });
  }
  throw new Error("No free slot left today");
}
