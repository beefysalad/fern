import "server-only";
import { db } from "@/lib/db";
import { fromDbDate, toDbDate, todayIn } from "@/lib/fern/dates";
import {
  fernExternalId,
  SyncAuthError,
  SyncEventError,
  SyncRetryError,
  SyncTokenError,
  SyncTokenExpiredError,
  type CalendarAdapter,
  type ExternalEvent,
  type PushEvent,
} from "@/lib/fern/calendar-sync/types";
import { calendarWindow } from "@/lib/fern/event-view";
import { lockLinkedEvent } from "./calendar-lock";

export type ProviderName = "GOOGLE" | "OUTLOOK";
export type SyncSummary = { created: number; updated: number; deleted: number; status: "ok" | "skipped" | "error" };

type Connection = NonNullable<Awaited<ReturnType<typeof findConnection>>>;
type EventRow = NonNullable<Awaited<ReturnType<typeof db.event.findFirst>>>;

const findConnection = (userId: string, provider: ProviderName) => db.calendarConnection.findUnique({ where: { userId_provider: { userId, provider } } });
const activeConnection = async (userId: string, provider: ProviderName) => {
  const c = await findConnection(userId, provider);
  return c && c.status === "ACTIVE" ? c : null;
};
const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

const toPush = (e: EventRow): PushEvent => ({
  title: e.title,
  startsAt: e.startsAt.toISOString(),
  endsAt: e.endsAt.toISOString(),
  url: e.url,
  repeat: e.repeat,
  repeatUntil: e.repeatUntil ? fromDbDate(e.repeatUntil) : null,
});

/** Stores why a sync failed, for code that could not even build an adapter. */
export async function recordSyncFailure(userId: string, provider: ProviderName, error: unknown): Promise<void> {
  const c = await findConnection(userId, provider);
  if (c) await recordFailure(c.id, error);
}

/** Server log only: what went wrong, with the access token and the end of the message (where the reason is) kept short. */
function logUnexpected(error: unknown): void {
  if (!(error instanceof Error)) return console.error("[calendar-sync] unexpected non-error thrown:", typeof error);
  const { code, meta } = error as { code?: string; meta?: unknown };
  const tail = error.message.replace(/Bearer\s+\S+/g, "Bearer [redacted]").slice(-300);
  console.error(`[calendar-sync] unexpected ${error.name}${code ? ` ${code}` : ""}${meta ? ` ${JSON.stringify(meta).slice(0, 200)}` : ""}: ${tail}`);
}

const RECONNECT_AFTER_TOKEN_FAILURES = 3;
const TOKEN_EXPIRED = "Google Calendar access expired. Reconnect Google Calendar in Settings.";

/**
 * Stores why a sync failed. A revoked sign-in stops syncing; other failures are retried.
 * Several token failures in a row mean the grant was revoked or expired (Better Auth does not say which), so they ask for a reconnect.
 * Never stores unexpected error text.
 */
async function recordFailure(connectionId: string, error: unknown): Promise<void> {
  const known = error instanceof SyncAuthError || error instanceof SyncRetryError || error instanceof SyncEventError;
  if (!known) logUnexpected(error);
  const c = await db.calendarConnection.update({
    where: { id: connectionId },
    data: {
      lastError: known ? error.message.slice(0, 300) : "Sync failed unexpectedly",
      ...(error instanceof SyncAuthError ? { status: "NEEDS_RECONNECT" as const } : {}),
      ...(error instanceof SyncTokenError ? { failureCount: { increment: 1 } } : {}),
    },
  });
  if (error instanceof SyncTokenError && c.failureCount >= RECONNECT_AFTER_TOKEN_FAILURES) {
    await db.calendarConnection.update({ where: { id: connectionId }, data: { status: "NEEDS_RECONNECT", lastError: TOKEN_EXPIRED } });
  }
}

/** Connects (or reconnects) a provider. A reconnect clears the error and does a full import next. */
export async function connectCalendar(userId: string, provider: ProviderName): Promise<void> {
  await db.calendarConnection.upsert({
    where: { userId_provider: { userId, provider } },
    create: { userId, provider },
    update: { status: "ACTIVE", lastError: null, syncToken: null, failureCount: 0 },
  });
}

/**
 * Removes the link. Events stay in Fern as ordinary editable events and nothing is sent to the provider.
 * Each keeps the outside id it had, so connecting again recognises it instead of importing a copy.
 */
export async function disconnectCalendar(userId: string, provider: ProviderName): Promise<void> {
  const c = await findConnection(userId, provider);
  if (!c) return;
  await db.$transaction([
    // Raw so updatedAt stays as it is: Prisma would stamp it "now", and after a reconnect every event would then look
    // edited in Fern later than any change made in the provider meanwhile, so Fern's old copy would be pushed over it.
    db.$executeRaw`UPDATE "Event" SET "readOnly" = false WHERE "connectionId" = ${c.id}`,
    db.calendarConnection.delete({ where: { id: c.id } }),
  ]);
}

/** Which provider and outside id an event is linked to, so a deletion can be pushed after it is removed here. */
export async function linkOf(userId: string, eventId: string): Promise<{ provider: ProviderName; externalId: string } | null> {
  const e = await db.event.findFirst({ where: { id: eventId, userId }, include: { connection: true } });
  return e?.connection && e.externalId ? { provider: e.connection.provider, externalId: e.externalId } : null;
}

async function applyUpsert(userId: string, conn: Connection, e: ExternalEvent): Promise<"created" | "updated" | "same"> {
  const where = { connectionId_externalId: { connectionId: conn.id, externalId: e.externalId } };
  const remoteAt = new Date(e.updatedAt);
  const data = {
    title: e.title,
    startsAt: new Date(e.startsAt),
    endsAt: new Date(e.endsAt),
    url: e.url,
    repeat: e.repeat,
    repeatUntil: e.repeatUntil ? toDbDate(e.repeatUntil) : null,
    timeZone: e.repeat === "NONE" ? null : e.timeZone,
    readOnly: e.readOnly,
    externalEtag: e.etag,
    externalUpdatedAt: remoteAt,
    updatedAt: remoteAt, // Fern's copy now matches the provider's, so it is not "edited since the last sync"
  };
  const update = async (): Promise<"updated" | "same"> => {
    const existing = await db.event.findUnique({ where });
    if (!existing) return "same";
    const editedHere = existing.externalUpdatedAt !== null && existing.updatedAt > existing.externalUpdatedAt;
    // An event managed in the provider can only have been edited here while disconnected; the provider's copy wins.
    const providerWins = e.readOnly && editedHere;
    if (existing.externalEtag === e.etag && !providerWins) return "same"; // the version we already have, including our own pushes coming back
    if (editedHere && !providerWins && existing.updatedAt >= remoteAt) return "same"; // the later edit wins; the push pass sends ours
    // Only if nobody saved the event since it was read: a save in between is newer, and the push pass sends it.
    const { count } = await db.event.updateMany({ where: { id: existing.id, updatedAt: existing.updatedAt }, data });
    return count ? "updated" : "same";
  };

  if (!(await db.event.findUnique({ where, select: { id: true } }))) {
    // Left over from an earlier connection (disconnected, now connecting again): take it back instead of importing a copy.
    // updatedAt is kept, so taking it back is not an edit; readOnly comes back from the provider, even when nothing changed there.
    const adoptable = await db.event.findFirst({ where: { userId, connectionId: null, externalId: e.externalId }, select: { id: true, updatedAt: true } });
    if (adoptable) await db.event.update({ where: { id: adoptable.id }, data: { connectionId: conn.id, readOnly: e.readOnly, updatedAt: adoptable.updatedAt } });
  }
  if (await db.event.findUnique({ where, select: { id: true } })) return update();
  try {
    // Under the same lock as a delete in Fern: an event deleted after this sync fetched it is not brought back.
    const created = await db.$transaction(async (tx) => {
      await lockLinkedEvent(tx, conn.id, e.externalId);
      if (await tx.calendarDeletion.findUnique({ where: { connectionId_externalId: { connectionId: conn.id, externalId: e.externalId } }, select: { id: true } })) return false;
      await tx.event.create({ data: { ...data, userId, connectionId: conn.id, externalId: e.externalId, kind: e.url ? "MEETING" : "PERSONAL" } });
      return true;
    });
    return created ? "created" : "same";
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return update(); // another pull created it first
  }
}

/**
 * Sends Fern-side changes that have not reached the provider yet: linked events edited since the last sync, and
 * events that `pushSaved` marked for this connection but could not create there. Events that were already in Fern
 * when the calendar was connected are never marked, so they are never sent by a sync.
 * An event the provider refuses is settled and skipped from then on; it never blocks the others.
 */
async function pushPending(conn: Connection, adapter: CalendarAdapter): Promise<void> {
  const mine = await db.event.findMany({ where: { connectionId: conn.id, readOnly: false } });
  let refused = 0;
  for (const ev of mine) {
    const notCreatedYet = ev.externalId === null || ev.externalUpdatedAt === null;
    const edited = !notCreatedYet && ev.updatedAt > ev.externalUpdatedAt!;
    if (!notCreatedYet && !edited) continue;
    try {
      await pushOne(ev, conn, adapter);
    } catch (err) {
      if (!(err instanceof SyncEventError)) throw err; // sign-in or outage problems stop the run
      await settleRefused(ev);
      refused += 1;
    }
  }
  if (refused) {
    await db.calendarConnection.update({ where: { id: conn.id }, data: { lastError: `${refused} event${refused === 1 ? "" : "s"} could not be updated in Google.` } });
  }
}

/** The provider will not take this event: stop retrying it. A refused edit stays only in Fern; a refused create leaves a plain Fern event. */
async function settleRefused(ev: EventRow): Promise<void> {
  // Only the version that was refused: a save made since then is a new version and gets its own try.
  const where = { id: ev.id, updatedAt: ev.updatedAt };
  if (ev.externalId && ev.externalUpdatedAt) {
    await db.event.updateMany({ where, data: { externalUpdatedAt: ev.updatedAt, updatedAt: ev.updatedAt } });
  } else {
    await db.event.updateMany({ where, data: { connectionId: null, externalId: null, updatedAt: ev.updatedAt } });
  }
}

/** For an event deleted in Fern while its first push was out: makes its deletion wait for the provider again. Returns the new attempt, or null if there is nothing to delete. */
async function reopenDeletion(eventId: string, connectionId: string, externalId: string): Promise<Date | null> {
  if (await db.event.count({ where: { id: eventId } })) return null;
  const where = { connectionId, externalId };
  for (;;) {
    const last = await db.calendarDeletion.findUnique({ where: { connectionId_externalId: where }, select: { createdAt: true } });
    if (!last) return null;
    // Marks a new attempt (see settleDeletion), so it is always later than the one before, whatever the clock says.
    const createdAt = new Date(Math.max(Date.now(), last.createdAt.getTime() + 1));
    const { count } = await db.calendarDeletion.updateMany({ where: { ...where, createdAt: last.createdAt }, data: { confirmedAt: null, createdAt } });
    if (count) return createdAt; // else another push reopened it in between: take the next one
  }
}

async function pushOne(ev: EventRow, conn: Connection, adapter: CalendarAdapter): Promise<void> {
  if (ev.externalId === null || ev.externalUpdatedAt === null) {
    // New to the provider. Fern picks the id and stores it first, so a repeated or simultaneous push cannot create a
    // second copy, and a pull that sees the new event before the answer arrives finds this row.
    const externalId = ev.externalId ?? fernExternalId(ev.id);
    if (ev.externalId === null) {
      // Keeps updatedAt as read, so this bookkeeping does not count as an edit, unless the event was saved meanwhile.
      const claimed = await db.event.updateMany({ where: { id: ev.id, updatedAt: ev.updatedAt }, data: { connectionId: conn.id, externalId, updatedAt: ev.updatedAt } });
      if (!claimed.count && !(await db.event.updateMany({ where: { id: ev.id }, data: { connectionId: conn.id, externalId } })).count) return; // deleted meanwhile
    }
    try {
      await acknowledge(ev, await adapter.create(toPush(ev), externalId));
    } catch (err) {
      // It may have been created all the same (a lost answer). If it was deleted here, the next sync removes it.
      await reopenDeletion(ev.id, conn.id, externalId);
      throw err;
    }
    // Deleted in Fern while this was on its way (Undo right after adding): that delete may have reached the provider
    // before the event did and found nothing to remove, so remove it now.
    const attempt = await reopenDeletion(ev.id, conn.id, externalId);
    if (attempt) {
      await adapter.remove(externalId);
      await settleDeletion(conn.id, externalId, attempt);
    }
    return;
  }
  const r = await adapter.update(ev.externalId, toPush(ev), { fernOriginated: ev.externalId === fernExternalId(ev.id) });
  await acknowledge(ev, r);
}

/**
 * Records the provider's answer to a push of `sent`. If the event was saved again while the push was out, that newer
 * version never reached the provider: keep the provider's etag (so our own change coming back is recognised) but leave
 * the event marked as edited since the last sync, so the next push sends it.
 */
async function acknowledge(sent: EventRow, r: { etag: string; updatedAt: string }): Promise<void> {
  const at = new Date(r.updatedAt);
  const { count } = await db.event.updateMany({ where: { id: sent.id, updatedAt: sent.updatedAt }, data: { externalEtag: r.etag, externalUpdatedAt: at, updatedAt: at } });
  if (count) return;
  // updatedAt is left to Prisma (now), later than the version sent, so the event still counts as edited.
  await db.event.updateMany({ where: { id: sent.id }, data: { externalEtag: r.etag, externalUpdatedAt: sent.updatedAt } });
}

/**
 * Brings the provider's changes into Fern, then sends Fern's pending changes out. Never throws:
 * a failure is stored on the connection and shown in Settings.
 */
export async function pullChanges(userId: string, provider: ProviderName, adapter: CalendarAdapter, now: Date = new Date()): Promise<SyncSummary> {
  const conn = await activeConnection(userId, provider);
  if (!conn) return { created: 0, updated: 0, deleted: 0, status: "skipped" };
  const out: SyncSummary = { created: 0, updated: 0, deleted: 0, status: "ok" };
  try {
    const pref = await db.preference.findUnique({ where: { userId }, select: { timeZone: true } });
    const window = calendarWindow(todayIn(pref?.timeZone ?? "UTC", now), pref?.timeZone ?? "UTC");
    let full = conn.syncToken === null;
    let result;
    try {
      result = await adapter.list({ syncToken: conn.syncToken, window });
    } catch (err) {
      if (!(err instanceof SyncTokenExpiredError)) throw err;
      full = true;
      result = await adapter.list({ syncToken: null, window });
    }
    const seen = new Set<string>();
    // Deleted in Fern (confirmed by the provider or not): never bring these back. A delete that lands after this read
    // is caught when the import takes the event's lock.
    const pendingDelete = new Set((await db.calendarDeletion.findMany({ where: { connectionId: conn.id }, select: { externalId: true } })).map((d) => d.externalId));
    for (const e of result.upserts) {
      seen.add(e.externalId);
      if (pendingDelete.has(e.externalId)) continue;
      const r = await applyUpsert(userId, conn, e);
      if (r === "created") out.created += 1;
      else if (r === "updated") out.updated += 1;
    }
    if (result.deletedIds.length) {
      out.deleted += (await db.event.deleteMany({ where: { connectionId: conn.id, externalId: { in: result.deletedIds } } })).count;
    }
    if (full) {
      // A full import shows everything the provider has that is not over yet, so linked events missing from it were deleted there.
      const stale = await db.event.findMany({
        where: {
          connectionId: conn.id,
          externalId: { not: null },
          externalUpdatedAt: { not: null }, // only events that reached the provider; a new one still waiting to be created is not "deleted there"
          OR: [{ endsAt: { gt: window.from } }, { repeat: { not: "NONE" } }],
        },
        select: { id: true, externalId: true },
      });
      const gone = stale.filter((s) => s.externalId && !seen.has(s.externalId)).map((s) => s.id);
      if (gone.length) out.deleted += (await db.event.deleteMany({ where: { id: { in: gone } } })).count;
    }
    await db.calendarConnection.update({ where: { id: conn.id }, data: { syncToken: result.nextSyncToken, lastSyncedAt: now, lastError: null, failureCount: 0 } });
    await pushDeletions(conn, adapter);
    await pushPending(conn, adapter);
  } catch (err) {
    await recordFailure(conn.id, err);
    return { ...out, status: "error" };
  }
  return out;
}

/** After an event is saved in Fern: sends it to the provider. The Fern save already succeeded; a failure is only recorded. */
export async function pushSaved(userId: string, provider: ProviderName, eventId: string, adapter: CalendarAdapter): Promise<void> {
  const conn = await activeConnection(userId, provider);
  if (!conn) return;
  const ev = await db.event.findFirst({ where: { id: eventId, userId } });
  if (!ev || ev.readOnly || (ev.connectionId && ev.connectionId !== conn.id)) return;
  let sent = ev; // the version being pushed, which a refusal settles
  try {
    // Mark it as this connection's first, so a failed create is retried by the next sync.
    if (!ev.connectionId) sent = await db.event.update({ where: { id: ev.id }, data: { connectionId: conn.id } });
    await pushOne(sent, conn, adapter);
  } catch (err) {
    if (err instanceof SyncEventError) await settleRefused(sent).catch(() => {});
    await recordFailure(conn.id, err);
  }
}

/**
 * Confirms one provider-side delete: done, or refused for good. Either way it is not tried again. The record stays
 * for a while so that a sync which fetched the event before the delete still skips it.
 * `attempt` is the record's createdAt as read before asking: a late answer to an earlier attempt settles nothing.
 */
const settleDeletion = (connectionId: string, externalId: string, attempt: Date) =>
  db.calendarDeletion.updateMany({ where: { connectionId, externalId, confirmedAt: null, createdAt: attempt }, data: { confirmedAt: new Date() } });
const KEEP_CONFIRMED_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Retries provider deletes still waiting from earlier (see CalendarDeletion). An already-gone event counts as deleted;
 * a refused one is dropped so it never blocks the others; sign-in or outage problems stop the run and keep the rest.
 */
async function pushDeletions(conn: Connection, adapter: CalendarAdapter): Promise<void> {
  await db.calendarDeletion.deleteMany({ where: { connectionId: conn.id, confirmedAt: { lt: new Date(Date.now() - KEEP_CONFIRMED_MS) } } });
  const waiting = await db.calendarDeletion.findMany({ where: { connectionId: conn.id, confirmedAt: null }, orderBy: { createdAt: "asc" } });
  for (const d of waiting) {
    try {
      await adapter.remove(d.externalId);
    } catch (err) {
      if (!(err instanceof SyncEventError)) throw err;
    }
    await settleDeletion(conn.id, d.externalId, d.createdAt);
  }
}

/**
 * After a linked event is deleted in Fern: deletes it at the provider. A failure is only recorded; the
 * CalendarDeletion written with the delete keeps it waiting, and the next sync tries again.
 */
export async function pushDeleted(userId: string, provider: ProviderName, externalId: string, adapter: CalendarAdapter): Promise<void> {
  const conn = await activeConnection(userId, provider);
  if (!conn) return;
  const waiting = await db.calendarDeletion.findUnique({ where: { connectionId_externalId: { connectionId: conn.id, externalId } }, select: { createdAt: true } });
  const settle = async () => waiting && settleDeletion(conn.id, externalId, waiting.createdAt);
  try {
    await adapter.remove(externalId);
    await settle();
  } catch (err) {
    if (err instanceof SyncEventError) await settle().catch(() => {});
    await recordFailure(conn.id, err);
  }
}
