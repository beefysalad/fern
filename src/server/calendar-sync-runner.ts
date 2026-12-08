import "server-only";
import { db } from "@/lib/db";
import { connectCalendar, disconnectCalendar, pullChanges, pushDeleted, pushSaved, recordSyncFailure, type ProviderName } from "./calendar-sync";
import { CALENDAR_SCOPE, googleAdapterFor } from "./google-calendar";

/** What the browser may know about a connection: never tokens, ids or sync positions. */
export type CalendarStatus = {
  provider: ProviderName;
  status: "NOT_CONNECTED" | "ACTIVE" | "NEEDS_RECONNECT";
  lastSyncedAt: string | null;
  lastError: string | null;
};
export type SyncReport = { changed: boolean; status: CalendarStatus[] };

const GOOGLE: ProviderName = "GOOGLE";

export async function calendarStatus(userId: string): Promise<CalendarStatus[]> {
  const c = await db.calendarConnection.findUnique({ where: { userId_provider: { userId, provider: GOOGLE } } });
  return [{ provider: GOOGLE, status: c?.status ?? "NOT_CONNECTED", lastSyncedAt: c?.lastSyncedAt?.toISOString() ?? null, lastError: c?.lastError ?? null }];
}

/** Pulls from Google and sends pending changes. Never throws; problems show up in the status. */
export async function syncNow(userId: string): Promise<SyncReport> {
  const c = await db.calendarConnection.findUnique({ where: { userId_provider: { userId, provider: GOOGLE } } });
  if (!c || c.status !== "ACTIVE") return { changed: false, status: await calendarStatus(userId) };
  let changed = false;
  try {
    const summary = await pullChanges(userId, GOOGLE, await googleAdapterFor(userId));
    changed = summary.created + summary.updated + summary.deleted > 0;
  } catch (err) {
    await recordSyncFailure(userId, GOOGLE, err); // no adapter: the token could not be used
  }
  return { changed, status: await calendarStatus(userId) };
}

/** Connects Google after the person granted calendar access, then runs the first import. */
export async function connectGoogle(userId: string): Promise<SyncReport> {
  const account = await db.account.findFirst({ where: { userId, providerId: "google" }, select: { scope: true } });
  if (!(account?.scope ?? "").split(/[\s,]+/).includes(CALENDAR_SCOPE)) throw new Error("Google Calendar permission was not granted");
  await connectCalendar(userId, GOOGLE);
  return syncNow(userId);
}

export async function disconnectGoogle(userId: string): Promise<void> {
  await disconnectCalendar(userId, GOOGLE);
}

/** After an event is saved in Fern. The save already succeeded, so this never throws. */
export async function afterEventSaved(userId: string, eventId: string): Promise<void> {
  const c = await db.calendarConnection.findUnique({ where: { userId_provider: { userId, provider: GOOGLE } } });
  if (!c || c.status !== "ACTIVE") return;
  try {
    await pushSaved(userId, GOOGLE, eventId, await googleAdapterFor(userId));
  } catch (err) {
    await recordSyncFailure(userId, GOOGLE, err).catch(() => {});
  }
}

/** After a linked event is deleted in Fern. `link` comes from `linkOf`, read before the delete. */
export async function afterEventDeleted(userId: string, link: { provider: ProviderName; externalId: string } | null): Promise<void> {
  if (!link) return;
  const c = await db.calendarConnection.findUnique({ where: { userId_provider: { userId, provider: link.provider } } });
  if (!c || c.status !== "ACTIVE") return;
  try {
    await pushDeleted(userId, link.provider, link.externalId, await googleAdapterFor(userId));
  } catch (err) {
    await recordSyncFailure(userId, link.provider, err).catch(() => {});
  }
}
