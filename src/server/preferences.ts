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
