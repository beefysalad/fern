import { db } from "@/lib/db";

export async function updateTimeZone(userId: string, timeZone: string): Promise<void> {
  try {
    if (!timeZone.trim()) throw new Error("Empty time zone");
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    throw new Error("Invalid time zone");
  }

  await db.preference.update({ where: { userId }, data: { timeZone } });
}

/**
 * Stores the browser's time zone, but only while the preference still holds the server default ("UTC").
 * Never overwrites a zone the user has, and swallows an invalid zone so a bad client value is harmless.
 */
export async function syncTimeZoneIfDefault(userId: string, browserTimeZone: string): Promise<void> {
  try {
    new Intl.DateTimeFormat("en", { timeZone: browserTimeZone });
  } catch {
    return;
  }
  await db.preference.updateMany({ where: { userId, timeZone: "UTC" }, data: { timeZone: browserTimeZone } });
}
