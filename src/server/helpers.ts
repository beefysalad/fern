import "server-only";
import { db } from "@/lib/db";
import { helpersOf, type Helper } from "@/lib/fern/helpers";

/** The person's own live connections as helpers, with the last call that worked. `now` is this clock, to compare the times with. */
export async function listHelpers(userId: string, now: Date = new Date()): Promise<{ now: string; helpers: Helper[] }> {
  const [grants, tokens] = await Promise.all([
    db.oauthConsent.findMany({ where: { userId, client: { OR: [{ disabled: false }, { disabled: null }] } }, select: { id: true, createdAt: true, client: { select: { name: true } } } }),
    db.apiToken.findMany({ where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true, createdAt: true, name: true } }),
  ]);
  const [byGrant, byToken] = await Promise.all([
    db.mcpCall.groupBy({ by: ["oauthGrantId"], where: { ok: true, oauthGrantId: { in: grants.map((g) => g.id) } }, _max: { at: true } }),
    db.mcpCall.groupBy({ by: ["tokenId"], where: { ok: true, tokenId: { in: tokens.map((t) => t.id) } }, _max: { at: true } }),
  ]);
  const used = new Map([...byGrant.map((c) => [c.oauthGrantId, c._max.at] as const), ...byToken.map((c) => [c.tokenId, c._max.at] as const)]);
  const connected = [...grants.map((g) => ({ id: g.id, name: g.client.name, since: g.createdAt })), ...tokens.map((t) => ({ id: t.id, name: t.name, since: t.createdAt }))];
  return { now: now.toISOString(), helpers: helpersOf(connected.map((c) => ({ ...c, lastUsedAt: used.get(c.id) ?? null }))) };
}
