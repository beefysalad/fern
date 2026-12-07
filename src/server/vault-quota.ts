import { db } from "@/lib/db";

export type QuotaBucket = "tmdb" | "preview";
export const QUOTA_DEFAULTS = {
  tmdb: { limit: 30, windowSec: 60 },
  preview: { limit: 20, windowSec: 60 },
} as const;

// Atomic: one upsert increments the counter for the current window and returns it.
export async function takeQuota(
  userId: string,
  bucket: QuotaBucket,
  limit: number = QUOTA_DEFAULTS[bucket].limit,
  windowSec: number = QUOTA_DEFAULTS[bucket].windowSec,
): Promise<boolean> {
  const windowMs = windowSec * 1000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "VaultUsage" ("userId", "bucket", "windowStart", "count")
    VALUES (${userId}, ${bucket}, ${windowStart}, 1)
    ON CONFLICT ("userId", "bucket", "windowStart")
    DO UPDATE SET "count" = "VaultUsage"."count" + 1
    RETURNING "count"`;
  return Number(rows[0].count) <= limit;
}

const MAX_PREVIEWS = 2;
const active = new Map<string, number>();

// In-process cap per user per instance; returns null when full.
export async function withPreviewSlot<T>(userId: string, fn: () => Promise<T>): Promise<T | null> {
  const current = active.get(userId) ?? 0;
  if (current >= MAX_PREVIEWS) return null;
  active.set(userId, current + 1);
  try {
    return await fn();
  } finally {
    const left = (active.get(userId) ?? 1) - 1;
    if (left <= 0) active.delete(userId);
    else active.set(userId, left);
  }
}
