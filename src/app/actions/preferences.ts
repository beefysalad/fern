"use server";

import { z } from "zod";
import { syncTimeZoneIfDefault } from "@/server/preferences";
import { requireUser } from "@/server/session";

const zoneSchema = z.string().min(1).max(64);

export async function syncTimeZone(browserTimeZone: string): Promise<void> {
  const user = await requireUser();
  const parsed = zoneSchema.safeParse(browserTimeZone);
  if (!parsed.success) return;
  await syncTimeZoneIfDefault(user.id, parsed.data);
}
