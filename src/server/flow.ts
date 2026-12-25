import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { addDays, dayRangeUtc, todayIn } from "@/lib/fern/dates";
import { cleanPresets, completeIfDue, FLOW_PRESET_LIMITS, finishEarly, isFlowPreset, samePreset, weekStats, FLOW_PRESETS, type FlowPreset, type FlowWeek } from "@/lib/fern/flow";
import { expandOccurrences } from "@/lib/fern/recurrence";
import { listEvents } from "./events";

export type FlowSessionView = {
  id: string;
  label: string | null;
  taskId: string | null;
  listId: string | null;
  eventId: string | null;
  focusMinutes: number;
  breakMinutes: number;
  startedAt: string;
  pausedAt: string | null;
  pausedMs: number;
  endedAt: string | null;
  minutes: number | null;
  breakEndsAt: string | null;
  source: "TIMER" | "MANUAL";
};
export type FlowPlanned = { id: string; title: string; taskId: string | null; startsAt: string; endsAt: string };
export type FlowSummary = {
  /** The server's clock, so a client can correct for its own. */
  now: string;
  today: string;
  prefs: { focusMinutes: number; breakMinutes: number; dailyGoal: number; timeZone: string; presets: FlowPreset[] };
  active: FlowSessionView | null;
  /** The end of the break after the latest session, while it is still to come. */
  breakEndsAt: string | null;
  /** The latest finished session, for "Start next". */
  last: FlowSessionView | null;
  /** Today's finished sessions, oldest first. */
  todaySessions: FlowSessionView[];
  todayMinutes: number;
  week: FlowWeek;
  /** Today's Block time (FOCUS events) that hasn't ended. */
  planned: FlowPlanned[];
  /** The person's lists, for the start tiles and the week's split. */
  lists: { id: string; name: string; color: string }[];
};

type Tx = Prisma.TransactionClient;
type Row = Prisma.FlowSessionGetPayload<object>;
const MIN = 60_000;
const STREAK_LOOKBACK = 60;

const toView = (r: Row): FlowSessionView => ({
  id: r.id, label: r.label, taskId: r.taskId, listId: r.listId, eventId: r.eventId,
  focusMinutes: r.focusMinutes, breakMinutes: r.breakMinutes,
  startedAt: r.startedAt.toISOString(), pausedAt: r.pausedAt?.toISOString() ?? null, pausedMs: r.pausedMs,
  endedAt: r.endedAt?.toISOString() ?? null, minutes: r.minutes, breakEndsAt: r.breakEndsAt?.toISOString() ?? null, source: r.source,
});

/** A session left paused this long is closed at the moment it was paused. */
const STALE_PAUSE_MS = 12 * 3_600_000;

/** Locks the person's open session row, so two tabs' changes to it run one after the other. */
async function openRow(tx: Tx, userId: string): Promise<Row | null> {
  const ids = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "FlowSession" WHERE "userId" = ${userId} AND "endedAt" IS NULL FOR UPDATE`;
  return ids.length ? tx.flowSession.findUnique({ where: { id: ids[0].id } }) : null;
}

/** Completes the open session if its time is up (dated at its real end), and returns whatever is still open. */
async function settleOpen(tx: Tx, userId: string, now: Date, noDiscard?: string): Promise<Row | null> {
  const open = await openRow(tx, userId);
  if (!open) return null;
  const stale = !!open.pausedAt && now.getTime() - open.pausedAt.getTime() > STALE_PAUSE_MS;
  const end = completeIfDue(open, now) ?? (stale ? finishEarly(open, open.pausedAt!) : null);
  if (end) await tx.flowSession.update({ where: { id: open.id }, data: end });
  else if (stale) {
    // Under a minute: nothing to keep. A caller that must never discard gets an error (and the transaction rolls back) instead.
    if (noDiscard) throw new Error(noDiscard);
    await tx.flowSession.delete({ where: { id: open.id } });
  }
  else return open;
  return null;
}

/**
 * The same settling worked out in memory, writing and locking nothing (for read-only callers).
 * An expired session, or a stale-paused one with a minute or more of focus, comes back as `settled` (completed in memory only).
 * A stale-paused one with under a minute is not deleted: it stays `open`, still paused.
 */
async function peekOpen(tx: Tx, userId: string, now: Date): Promise<{ open: Row | null; settled: Row | null }> {
  const open = await tx.flowSession.findFirst({ where: { userId, endedAt: null } });
  if (!open) return { open: null, settled: null };
  const stale = !!open.pausedAt && now.getTime() - open.pausedAt.getTime() > STALE_PAUSE_MS;
  const end = completeIfDue(open, now) ?? (stale ? finishEarly(open, open.pausedAt!) : null);
  return end ? { open: null, settled: { ...open, ...end } } : { open, settled: null };
}

/** One writer at a time per person for changes that look at other rows (past sessions). */
const lockPerson = (tx: Tx, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"flow:" + userId}))`;

async function flowPrefs(tx: Tx, userId: string) {
  const row = await tx.preference.findUnique({ where: { userId }, select: { timeZone: true, flowFocusMinutes: true, flowBreakMinutes: true, flowDailyGoal: true, flowPresets: true } });
  return { timeZone: row?.timeZone ?? "UTC", focusMinutes: row?.flowFocusMinutes ?? 25, breakMinutes: row?.flowBreakMinutes ?? 5, dailyGoal: row?.flowDailyGoal ?? 4, presets: cleanPresets(row?.flowPresets) };
}

/**
 * `persist: false` is for read-only callers (the MCP get_flow): it never writes, deletes or locks. A session that has run out
 * (or sat paused over 12 hours with a minute or more of focus) is reported as finished, as the app would settle it, but only in
 * the response. A stale-paused session under a minute, which the app would delete, is reported as the paused active session.
 */
export async function getFlowSummary(userId: string, now: Date = new Date(), opts: { persist?: boolean } = {}): Promise<FlowSummary> {
  const persist = opts.persist !== false;
  const { active, prefs, rows, last } = await db.$transaction(async (tx) => {
    let active: Row | null, settled: Row | null = null;
    if (persist) active = await settleOpen(tx, userId, now);
    else ({ open: active, settled } = await peekOpen(tx, userId, now));
    const prefs = await flowPrefs(tx, userId);
    const today = todayIn(prefs.timeZone, now);
    const from = dayRangeUtc(addDays(today, -STREAK_LOOKBACK), prefs.timeZone).start;
    let rows = await tx.flowSession.findMany({ where: { userId, endedAt: { not: null }, startedAt: { gte: from } }, orderBy: { startedAt: "asc" } });
    let last = await tx.flowSession.findFirst({ where: { userId, endedAt: { not: null }, source: "TIMER" }, orderBy: { endedAt: "desc" } });
    if (settled) {
      // The in-memory finish counts as the latest session; any other finished session ended before it started.
      if (settled.startedAt >= from) rows = [...rows, settled].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
      last = settled;
    }
    return { active, prefs, rows, last };
  });
  const tz = prefs.timeZone;
  const today = todayIn(tz, now);
  const day = dayRangeUtc(today, tz);
  const todayRows = rows.filter((r) => r.startedAt >= day.start && r.startedAt < day.end);
  const [events, lists] = await Promise.all([
    listEvents(userId, { from: day.start, to: day.end }),
    db.list.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, color: true } }),
  ]);
  const planned = events
    .filter((e) => e.kind === "FOCUS")
    .flatMap((e) => expandOccurrences(e, { from: day.start, to: day.end }, tz).map((o) => ({ id: e.id, title: e.title, taskId: e.taskId, startsAt: o.startsAt, endsAt: o.endsAt })))
    .filter((p) => Date.parse(p.endsAt) > now.getTime())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return {
    now: now.toISOString(),
    today,
    prefs: { focusMinutes: prefs.focusMinutes, breakMinutes: prefs.breakMinutes, dailyGoal: prefs.dailyGoal, timeZone: tz, presets: prefs.presets },
    active: active && toView(active),
    breakEndsAt: !active && last?.breakEndsAt && last.breakEndsAt > now ? last.breakEndsAt.toISOString() : null,
    last: last && toView(last),
    todaySessions: todayRows.map(toView),
    todayMinutes: todayRows.reduce((a, r) => a + (r.minutes ?? 0), 0),
    week: weekStats(rows.map((r) => ({ startedAt: r.startedAt, minutes: r.minutes ?? 0, listId: r.listId })), today, tz),
    planned,
    lists,
  };
}

const id = z.string().min(1).max(128);
const label = z.string().trim().max(120).transform((s) => s || null).nullish();
const startSchema = z.object({ label, taskId: id.nullish(), listId: id.nullish(), eventId: id.nullish() });
export type FlowStartInput = z.input<typeof startSchema>;

const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** `refuseDiscard` makes a stale-paused session under a minute stop the start (nothing changes) instead of being deleted. */
export async function startFlow(userId: string, input: FlowStartInput, now: Date = new Date(), opts: { refuseDiscard?: boolean } = {}): Promise<FlowSessionView> {
  const parsed = startSchema.parse(input);
  try {
    return await db.$transaction(async (tx) => {
      await lockPerson(tx, userId);
      if (await settleOpen(tx, userId, now, opts.refuseDiscard ? PAUSED_WAITING : undefined)) throw new Error("A Flow session is already running");
      const prefs = await flowPrefs(tx, userId);
      let { label = null, taskId = null, listId = null } = parsed;
      const eventId = parsed.eventId ?? null;
      if (eventId) {
        const ev = await tx.event.findFirst({ where: { id: eventId, userId, kind: "FOCUS" }, select: { title: true, taskId: true } });
        if (!ev) throw new Error("Not found");
        label ??= ev.title;
        taskId ??= ev.taskId;
      }
      if (taskId) {
        const task = await tx.task.findFirst({ where: { id: taskId, userId }, select: { listId: true, title: true } });
        if (!task) throw new Error("Not found");
        listId ??= task.listId;
        label ??= task.title.slice(0, 120);
      }
      if (listId && !(await tx.list.findFirst({ where: { id: listId, userId }, select: { id: true } }))) throw new Error("Not found");
      const row = await tx.flowSession.create({
        data: { userId, label, taskId, listId, eventId, focusMinutes: prefs.focusMinutes, breakMinutes: prefs.breakMinutes, startedAt: now },
      });
      return toView(row);
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error("A Flow session is already running");
    throw e;
  }
}

/** Finished sessions per task, for the given tasks of this person, or for all of them when no list is given (only those started on or after `since`, if given): how many, and how many minutes. Tasks with none are left out. */
export async function taskFocus(userId: string, taskIds?: string[], since?: Date): Promise<{ taskId: string; sessions: number; minutes: number }[]> {
  // No list means every task that has a finished session, so the caller never has to send its whole task list.
  const ids = taskIds && [...new Set(taskIds)].slice(0, 500);
  if (ids && !ids.length) return [];
  const rows = await db.flowSession.groupBy({
    by: ["taskId"],
    where: { userId, taskId: ids ? { in: ids } : { not: null }, endedAt: { not: null }, ...(since ? { startedAt: { gte: since } } : {}) },
    _count: { _all: true },
    _sum: { minutes: true },
  });
  return rows.flatMap((r) => (r.taskId ? [{ taskId: r.taskId, sessions: r._count._all, minutes: r._sum.minutes ?? 0 }] : []));
}

const PAUSED_WAITING = "A paused Flow session is waiting. Open Fern to clear it.";

/** `refuseDiscard` makes a stale-paused session under a minute throw (nothing changes) instead of being deleted. */
export async function pauseFlow(userId: string, now: Date = new Date(), opts: { refuseDiscard?: boolean } = {}): Promise<void> {
  await db.$transaction(async (tx) => {
    const open = await settleOpen(tx, userId, now, opts.refuseDiscard ? PAUSED_WAITING : undefined);
    if (open && !open.pausedAt) await tx.flowSession.update({ where: { id: open.id }, data: { pausedAt: now } });
  });
}

export async function resumeFlow(userId: string, now: Date = new Date(), opts: { refuseDiscard?: boolean } = {}): Promise<void> {
  await db.$transaction(async (tx) => {
    const open = await settleOpen(tx, userId, now, opts.refuseDiscard ? PAUSED_WAITING : undefined);
    if (!open?.pausedAt) return;
    const pausedMs = open.pausedMs + Math.max(0, now.getTime() - open.pausedAt.getTime());
    await tx.flowSession.update({ where: { id: open.id }, data: { pausedAt: null, pausedMs } });
  });
}

/** Finish before the time is up: keeps the whole minutes spent, or drops a session under a minute. */
export const UNDER_A_MINUTE = "That session has run for under a minute, so finishing it would discard it. Let it run, or end it in the Fern app.";
/** `only` is the session the person saw: when another one is open by now, nothing changes. `keepOnly` makes a session under a minute throw (nothing changes) instead of being deleted, judged on the locked row. */
export async function finishFlow(userId: string, now: Date = new Date(), opts: { keepOnly?: boolean; only?: string } = {}): Promise<void> {
  await db.$transaction(async (tx) => {
    const open = await settleOpen(tx, userId, now, opts.keepOnly ? UNDER_A_MINUTE : undefined);
    if (!open || (opts.only && open.id !== opts.only)) return;
    const end = finishEarly(open, now);
    if (end) await tx.flowSession.update({ where: { id: open.id }, data: end });
    else if (opts.keepOnly) throw new Error(UNDER_A_MINUTE);
    else await tx.flowSession.delete({ where: { id: open.id } });
  });
}

/** `only` as in `finishFlow`. */
export async function discardFlow(userId: string, now: Date = new Date(), only?: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const open = await settleOpen(tx, userId, now); // a session that already ran out stays as finished
    if (open && (!only || open.id === only)) await tx.flowSession.delete({ where: { id: open.id } });
  });
}

export async function skipBreak(userId: string): Promise<void> {
  const last = await db.flowSession.findFirst({ where: { userId, endedAt: { not: null }, source: "TIMER" }, orderBy: { endedAt: "desc" }, select: { id: true } });
  if (last) await db.flowSession.update({ where: { id: last.id }, data: { breakEndsAt: null } });
}

const logSchema = z.object({ startedAt: z.date(), minutes: z.number().int().min(1).max(180), label, taskId: id.nullish(), listId: id.nullish() });
export type FlowLogInput = z.input<typeof logSchema>;

/** Adds a session done without the timer. It can't be in the future or overlap another session, the open one included. */
export async function logFlow(userId: string, input: FlowLogInput, now: Date = new Date()): Promise<FlowSessionView> {
  const parsed = logSchema.parse(input);
  const { startedAt, minutes, label = null, taskId = null } = parsed;
  let listId = parsed.listId ?? null;
  const endedAt = new Date(startedAt.getTime() + minutes * MIN);
  if (endedAt.getTime() > now.getTime()) throw new Error("That session hasn't finished yet: it ends in the future");
  return db.$transaction(async (tx) => {
    await lockPerson(tx, userId);
    await settleOpen(tx, userId, now);
    const overlap = await tx.flowSession.findFirst({
      where: { userId, startedAt: { lt: endedAt }, OR: [{ endedAt: null }, { endedAt: { gt: startedAt } }] },
      select: { id: true },
    });
    if (overlap) throw new Error("That time overlaps another Flow session");
    if (taskId) {
      const task = await tx.task.findFirst({ where: { id: taskId, userId }, select: { listId: true } });
      if (!task) throw new Error("Not found");
      listId ??= task.listId;
    }
    if (listId && !(await tx.list.findFirst({ where: { id: listId, userId }, select: { id: true } }))) throw new Error("Not found");
    const { breakMinutes } = await flowPrefs(tx, userId);
    const row = await tx.flowSession.create({
      data: { userId, label, taskId, listId, focusMinutes: minutes, breakMinutes, startedAt, endedAt, minutes, source: "MANUAL" },
    });
    return toView(row);
  });
}

export async function deleteFlow(userId: string, sessionId: string): Promise<void> {
  await db.flowSession.deleteMany({ where: { id: sessionId, userId } });
}

const settingsSchema = z.object({
  focusMinutes: z.number().int().min(1).max(180),
  breakMinutes: z.number().int().min(0).max(60),
  dailyGoal: z.number().int().min(1).max(12),
});
export type FlowSettingsInput = z.infer<typeof settingsSchema>;

const presetsSchema = z.array(z.object({ focus: z.number(), break: z.number() }).strict()).max(FLOW_PRESET_LIMITS.max);

/**
 * Replaces the person's saved presets. Every entry must be a valid length and none may repeat a built-in or another entry;
 * nothing is saved otherwise. Allowed while a session runs: it only changes the list of choices.
 */
export async function updateFlowPresets(userId: string, input: unknown): Promise<FlowPreset[]> {
  const list = presetsSchema.parse(input);
  if (!list.every(isFlowPreset)) throw new Error("Invalid preset");
  if (list.some((p, i) => FLOW_PRESETS.some((b) => samePreset(b, p)) || list.findIndex((o) => samePreset(o, p)) !== i)) throw new Error("Duplicate preset");
  const data = { flowPresets: list as Prisma.InputJsonValue };
  await db.preference.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  return list;
}

export async function updateFlowSettings(userId: string, input: FlowSettingsInput): Promise<void> {
  const { focusMinutes, breakMinutes, dailyGoal } = settingsSchema.parse(input);
  await db.$transaction(async (tx) => {
    if (await settleOpen(tx, userId, new Date())) throw new Error("Finish the running session first");
    const data = { flowFocusMinutes: focusMinutes, flowBreakMinutes: breakMinutes, flowDailyGoal: dailyGoal };
    await tx.preference.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  });
}
