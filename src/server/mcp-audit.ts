import "server-only";
import { db } from "@/lib/db";

export const RATE_PER_MINUTE = 120;
const WINDOW_MS = 60_000;
const KEEP_MS = 30 * 86_400_000;
const PRUNE_EVERY_MS = 3_600_000;

// Last time each token's old rows were swept, so a busy token isn't checked on every call.
const lastSwept = new Map<string, number>();

/** Records a call for the token, or returns null (inserting nothing) when it already made 120 in the last minute. */
export async function claimCall(tokenId: string, tool: string, now: Date = new Date()): Promise<{ callId: string } | null> {
  const claimed = await db.$transaction(async (tx) => {
    // The count and the insert happen together, so concurrent calls can't slip past the limit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"mcp:" + tokenId}))`;
    const recent = await tx.mcpCall.count({ where: { tokenId, at: { gt: new Date(now.getTime() - WINDOW_MS) } } });
    if (recent >= RATE_PER_MINUTE) return null;
    return tx.mcpCall.create({ data: { tokenId, tool, at: now }, select: { id: true } });
  }, { maxWait: 10_000, timeout: 10_000 });
  if (!claimed) return null;
  // The row is already committed, so a failed sweep must never fail the claim.
  try {
    await sweepToken(tokenId, now);
  } catch {
    // retried on the next call, since lastSwept is only set after success
  }
  return { callId: claimed.id };
}

async function sweepToken(tokenId: string, now: Date) {
  const last = lastSwept.get(tokenId);
  if (last !== undefined && Math.abs(now.getTime() - last) < PRUNE_EVERY_MS) return;
  const cutoff = new Date(now.getTime() - KEEP_MS);
  const old = await db.mcpCall.findFirst({ where: { tokenId, at: { lt: cutoff } }, select: { id: true } });
  if (old) await db.mcpCall.deleteMany({ where: { tokenId, at: { lt: cutoff } } });
  lastSwept.set(tokenId, now.getTime());
}

export async function finishCall(callId: string, ok: boolean): Promise<void> {
  await db.mcpCall.updateMany({ where: { id: callId }, data: { ok } });
}

export async function recentCalls(userId: string, tokenId: string, limit = 20): Promise<{ tool: string; ok: boolean; at: Date }[]> {
  return db.mcpCall.findMany({
    where: { tokenId, token: { userId } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: Math.min(100, Math.max(1, Math.floor(limit) || 1)),
    select: { tool: true, ok: true, at: true },
  });
}

export async function pruneCalls(now: Date = new Date()): Promise<void> {
  await db.mcpCall.deleteMany({ where: { at: { lt: new Date(now.getTime() - KEEP_MS) } } });
}
