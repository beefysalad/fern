import "server-only";
import { db } from "@/lib/db";

export const RATE_PER_MINUTE = 120;
const WINDOW_MS = 60_000;
const KEEP_MS = 30 * 86_400_000;
const PRUNE_EVERY_MS = 3_600_000;

/**
 * Who a call is counted against: an API token, or an OAuth grant (one user's consent for one client). A grant outlives
 * its hourly access tokens, so a refresh keeps the same rate-limit budget and history.
 */
export type McpCallKey = { tokenId: string } | { grantId: string };

/** The advisory lock for a key; the kind is part of it, so a token and a grant can never share one. */
export const callLockKey = (key: McpCallKey) => ("tokenId" in key ? `mcp:token:${key.tokenId}` : `mcp:grant:${key.grantId}`);

const ownerWhere = (key: McpCallKey) => ("tokenId" in key ? { tokenId: key.tokenId } : { oauthGrantId: key.grantId });

// Last time a call by each key ran the sweep, so a busy caller doesn't trigger it on every call.
const lastSwept = new Map<string, number>();

/** Records a call for the key, or returns null (inserting nothing) when it already made 120 in the last minute. */
export async function claimCall(key: McpCallKey, tool: string, now: Date = new Date()): Promise<{ callId: string } | null> {
  const lock = callLockKey(key);
  const owner = ownerWhere(key);
  const claimed = await db.$transaction(async (tx) => {
    // The count and the insert happen together, so concurrent calls can't slip past the limit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
    const recent = await tx.mcpCall.count({ where: { ...owner, at: { gt: new Date(now.getTime() - WINDOW_MS) } } });
    if (recent >= RATE_PER_MINUTE) return null;
    return tx.mcpCall.create({ data: { ...owner, tool, at: now }, select: { id: true } });
  }, { maxWait: 10_000, timeout: 10_000 });
  if (!claimed) return null;
  // The row is already committed, so a failed sweep must never fail the claim.
  try {
    await sweep(lock, now);
  } catch {
    // retried on the next call, since lastSwept is only set after success
  }
  return { callId: claimed.id };
}

async function sweep(lock: string, now: Date) {
  const last = lastSwept.get(lock);
  if (last !== undefined && Math.abs(now.getTime() - last) < PRUNE_EVERY_MS) return;
  // Old rows of every token and grant go, so a revoked or idle one's history doesn't outlive the 30 days.
  await pruneCalls(now);
  lastSwept.set(lock, now.getTime());
}

export async function finishCall(callId: string, ok: boolean): Promise<void> {
  await db.mcpCall.updateMany({ where: { id: callId }, data: { ok } });
}

/**
 * The newest calls for one of the user's tokens or grants. A grant's calls are listed only while its consent row exists
 * (a revoked grant's rows wait for the prune but are no longer shown).
 */
export async function recentCalls(userId: string, key: McpCallKey, limit = 20): Promise<{ tool: string; ok: boolean; at: Date }[]> {
  if ("grantId" in key) {
    const grant = await db.oauthConsent.findFirst({ where: { id: key.grantId, userId }, select: { id: true } });
    if (!grant) return [];
  }
  return db.mcpCall.findMany({
    where: "tokenId" in key ? { tokenId: key.tokenId, token: { userId } } : { oauthGrantId: key.grantId },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: Math.min(100, Math.max(1, Math.floor(limit) || 1)),
    select: { tool: true, ok: true, at: true },
  });
}

export async function pruneCalls(now: Date = new Date()): Promise<void> {
  await db.mcpCall.deleteMany({ where: { at: { lt: new Date(now.getTime() - KEEP_MS) } } });
}
