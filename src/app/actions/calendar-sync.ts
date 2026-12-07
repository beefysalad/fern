"use server";

import { calendarStatus, connectGoogle, disconnectGoogle, syncNow, type CalendarStatus, type SyncReport } from "@/server/calendar-sync-runner";
import { requireUser } from "@/server/session";

export async function getCalendarStatusAction(): Promise<CalendarStatus[]> {
  const user = await requireUser();
  return calendarStatus(user.id);
}

/** Pulls changes from Google and sends pending ones. Safe to call often; does nothing when not connected. */
export async function syncNowAction(): Promise<SyncReport> {
  const user = await requireUser();
  return syncNow(user.id);
}

/** Called after Google sends the person back from the permission screen. */
export async function connectCalendarAction(): Promise<SyncReport> {
  const user = await requireUser();
  return connectGoogle(user.id);
}

export async function disconnectCalendarAction(): Promise<void> {
  const user = await requireUser();
  await disconnectGoogle(user.id);
}
