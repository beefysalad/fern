import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { lockLinkedEvent } from "./calendar-lock";
import { dayRangeUtc, fromDbDate, todayIn, toDbDate, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import { isImportedEvent } from "@/lib/fern/calendar-sync/types";
import { parseEventUrl } from "@/lib/fern/event-link";
import { expandOccurrences, REPEATS, type Repeat } from "@/lib/fern/recurrence";

export type EventKindValue = "MEETING" | "FOCUS" | "PERSONAL";
export type ServerEvent = {
  id: string;
  title: string;
  startsAt: string; // ISO instant
  endsAt: string; // ISO instant
  kind: EventKindValue;
  taskId: string | null;
  url: string | null;
  repeat: Repeat;
  /** Last day of the series as YYYY-MM-DD in its zone, inclusive; null means it never ends. */
  repeatUntil: string | null;
  /** The zone an imported series follows; null means the user's own zone. */
  timeZone: string | null;
  /** True for imported events Fern cannot represent; they are edited only in the outside calendar. */
  readOnly: boolean;
  /** The outside calendar this event is synced with, if any. */
  source: "GOOGLE" | "OUTLOOK" | null;
  /** Came from the outside calendar: only title and times can change in Fern; link and repeat stay as they are there. */
  imported: boolean;
};
export type EventInput = {
  id?: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  kind: EventKindValue;
  taskId?: string | null;
  url?: string | null;
  repeat?: Repeat;
  repeatUntil?: string | null;
};

const KINDS: EventKindValue[] = ["MEETING", "FOCUS", "PERSONAL"];
const MAX_TITLE = 200;
const MAX_LENGTH_MS = 24 * 3600_000;
const SLOT_MINUTES = 30;
const DAY_START = 8 * 60;
const DAY_END = 19 * 60;

/** The database, or a transaction to run inside so the work shares its connection and locks. */
type Client = typeof db | Prisma.TransactionClient;

type Row = { id: string; title: string; startsAt: Date; endsAt: Date; kind: EventKindValue; taskId: string | null; url: string | null; repeat: Repeat; repeatUntil: Date | null; timeZone: string | null; readOnly: boolean; connectionId: string | null; externalId: string | null; connection: { provider: "GOOGLE" | "OUTLOOK" } | null };
const WITH_SOURCE = { connection: { select: { provider: true } } } as const;

const toServerEvent = (r: Row): ServerEvent => ({
  id: r.id,
  title: r.title,
  startsAt: r.startsAt.toISOString(),
  endsAt: r.endsAt.toISOString(),
  kind: r.kind,
  taskId: r.taskId,
  url: r.url,
  repeat: r.repeat,
  repeatUntil: r.repeatUntil ? fromDbDate(r.repeatUntil) : null,
  timeZone: r.timeZone,
  readOnly: r.readOnly,
  source: r.connection?.provider ?? null,
  imported: isImportedEvent(r),
});

/**
 * Events that overlap [from, to): they start before `to` and end after `from`. A repeating series is
 * returned once (as its stored anchor) when it has started by `to` and has not ended before `from`;
 * use `expandOccurrences` to get its individual days.
 */
export async function listEvents(userId: string, range: { from: Date; to: Date }, client: Client = db): Promise<ServerEvent[]> {
  const rows = await client.event.findMany({
    where: {
      userId,
      OR: [
        { repeat: "NONE", startsAt: { lt: range.to }, endsAt: { gt: range.from } },
        {
          repeat: { not: "NONE" },
          startsAt: { lt: range.to },
          // Dates are stored as UTC midnight; one day of slack covers every time zone.
          OR: [{ repeatUntil: null }, { repeatUntil: { gte: new Date(range.from.getTime() - 86_400_000) } }],
        },
      ],
    },
    orderBy: { startsAt: "asc" },
    include: WITH_SOURCE,
  });
  return rows.map(toServerEvent);
}

/** Imported events Fern cannot represent are edited only in the outside calendar. Returns the event, if found. */
async function assertWritable(userId: string, eventId: string, client: Client = db) {
  const e = await client.event.findFirst({ where: { id: eventId, userId }, select: { id: true, readOnly: true, connectionId: true, externalId: true } });
  if (e?.readOnly) throw new Error("This event is managed in an outside calendar");
  return e;
}

export async function saveEvent(userId: string, input: EventInput, client: Client = db): Promise<ServerEvent> {
  const title = input.title.trim();
  if (!title || title.length > MAX_TITLE) throw new Error("Invalid title");
  if (!KINDS.includes(input.kind)) throw new Error("Invalid kind");
  const { startsAt, endsAt } = input;
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new Error("Invalid date");
  if (endsAt.getTime() <= startsAt.getTime()) throw new Error("An event must end after it starts");
  if (endsAt.getTime() - startsAt.getTime() > MAX_LENGTH_MS) throw new Error("An event can be at most 24 hours long");
  if (input.taskId && !(await client.task.findFirst({ where: { id: input.taskId, userId }, select: { id: true } }))) {
    throw new Error("Task not found");
  }
  const url = parseEventUrl(input.url);
  const repeat = input.repeat ?? "NONE";
  if (!REPEATS.includes(repeat)) throw new Error("Invalid repeat");
  let repeatUntil: Date | null = null;
  if (repeat !== "NONE" && input.repeatUntil) {
    let until: Date;
    try {
      until = toDbDate(input.repeatUntil);
    } catch {
      throw new Error("Invalid until date");
    }
    const pref = await client.preference.findUnique({ where: { userId }, select: { timeZone: true } });
    if (input.repeatUntil < utcToZoned(startsAt, pref?.timeZone ?? "UTC").ymd) throw new Error("The until date is before the event starts");
    repeatUntil = until;
  }
  // An edit that leaves taskId out keeps the event's task link (the calendar's dialog never sends it); null clears it.
  const data = { title, startsAt, endsAt, kind: input.kind, ...(input.id && input.taskId === undefined ? {} : { taskId: input.taskId ?? null }), url, repeat, repeatUntil };
  if (!input.id) {
    // A new event joins the connected calendar now, so a push that fails before it starts (no token) is still sent by
    // the next sync. Events made before connecting have no connection and stay in Fern only.
    const conn = await client.calendarConnection.findFirst({ where: { userId, provider: "GOOGLE", status: "ACTIVE" }, select: { id: true } });
    return toServerEvent(await client.event.create({ data: { ...data, userId, connectionId: conn?.id ?? null }, include: WITH_SOURCE }));
  }
  const existing = await assertWritable(userId, input.id, client);
  // Only title and times of an imported event reach the outside calendar; its link and repeat are kept, so they never
  // differ between the two without anyone seeing it.
  const writable = existing && isImportedEvent(existing) ? { title, startsAt, endsAt, kind: data.kind, ...("taskId" in data ? { taskId: data.taskId } : {}) } : data;
  const { count } = await client.event.updateMany({ where: { id: input.id, userId }, data: writable });
  if (count !== 1) throw new Error("Event not found");
  return toServerEvent(await client.event.findFirstOrThrow({ where: { id: input.id, userId }, include: WITH_SOURCE }));
}

/**
 * Deletes an event. A linked event also leaves a CalendarDeletion in the same transaction, so the provider-side
 * delete survives a failed or lost push: every sync retries it until the provider confirms.
 */
export async function deleteEvent(userId: string, eventId: string): Promise<void> {
  await assertWritable(userId, eventId);
  await db.$transaction(async (tx) => {
    // The first push stores the outside id just before it creates the event there. Holding the row makes it one or the
    // other: either the id is read here and the deletion recorded, or the push finds the event gone and sends nothing.
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} AND "userId" = ${userId} FOR UPDATE`;
    const e = await tx.event.findFirst({ where: { id: eventId, userId }, select: { connectionId: true, externalId: true } });
    // Holds off a sync that is about to import this event until the deletion record below is in place.
    if (e?.connectionId && e.externalId) await lockLinkedEvent(tx, e.connectionId, e.externalId);
    const { count } = await tx.event.deleteMany({ where: { id: eventId, userId } });
    if (count !== 1) throw new Error("Event not found");
    if (e?.connectionId && e.externalId) {
      await tx.calendarDeletion.createMany({ data: [{ connectionId: e.connectionId, externalId: e.externalId }], skipDuplicates: true });
    }
  });
}

/**
 * Blocks the next free 30-minute slot today (8:00 to 19:00 in the user's time zone) for a task
 * and links the event to it.
 */
export async function blockTimeForTask(userId: string, taskId: string, now: Date = new Date()): Promise<ServerEvent> {
  // One at a time per person: the user-row lock is held until this transaction ends, so a second request (another tab,
  // a double click) waits, then sees the slot the first one took. Everything runs inside the transaction, on its one
  // connection: work on a second connection could starve the pool under load and outlive the lock.
  // NO KEY UPDATE rather than UPDATE, the lighter lock that still makes a second request wait.
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
    return findAndBlockSlot(tx, userId, taskId, now);
  });
}

async function findAndBlockSlot(tx: Prisma.TransactionClient, userId: string, taskId: string, now: Date): Promise<ServerEvent> {
  const task = await tx.task.findFirst({ where: { id: taskId, userId }, select: { id: true, title: true } });
  if (!task) throw new Error("Task not found");
  const { timeZone } = await tx.preference.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } });

  const today = todayIn(timeZone, now);
  const { start: dayStart, end: dayEnd } = dayRangeUtc(today, timeZone);
  const busy = (await listEvents(userId, { from: dayStart, to: dayEnd }, tx)).flatMap((e) => expandOccurrences(e, { from: dayStart, to: dayEnd }, timeZone));
  const taken = busy.map((e) => ({ s: Date.parse(e.startsAt), e: Date.parse(e.endsAt) }));

  const nowMinutes = utcToZoned(now, timeZone).minutes;
  for (let t = Math.max(DAY_START, Math.ceil(nowMinutes / SLOT_MINUTES) * SLOT_MINUTES); t < DAY_END; t += SLOT_MINUTES) {
    const startsAt = zonedTimeToUtc(today, t, timeZone);
    const endsAt = zonedTimeToUtc(today, t + SLOT_MINUTES, timeZone);
    if (taken.some((x) => startsAt.getTime() < x.e && endsAt.getTime() > x.s)) continue;
    return saveEvent(userId, { title: ("Focus: " + task.title).slice(0, MAX_TITLE), startsAt, endsAt, kind: "FOCUS", taskId: task.id }, tx);
  }
  throw new Error("No free slot left today");
}
