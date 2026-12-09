import "server-only";
import { db } from "@/lib/db";
import { hashToken, MCP_AREAS, newToken, TOKEN_PREFIX, type McpArea } from "@/lib/fern/api-token";
import type { McpCallKey } from "@/server/mcp-audit";
import { resolveOAuthAccess } from "@/server/oauth-grants";

/** Who an MCP request acts for and what it may do; the same whether it came with a fern_ token or an OAuth token. */
export type McpAuth = { userId: string; canWrite: boolean; areas: McpArea[]; key: McpCallKey };
export type ApiTokenView = {
  id: string;
  name: string;
  prefix: string;
  canWrite: boolean;
  areas: McpArea[];
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

const DAY_MS = 86_400_000;
const TOUCH_MS = 60_000;
const toAreas = (areas: string[]) => areas.filter((a): a is McpArea => (MCP_AREAS as readonly string[]).includes(a));

export async function createApiToken(
  userId: string,
  input: { name: string; canWrite: boolean; areas: McpArea[]; expiresInDays: 30 | 90 | null },
  now: Date = new Date(),
): Promise<{ id: string; token: string }> {
  const { token, hash, prefix } = newToken();
  const row = await db.apiToken.create({
    data: {
      userId,
      name: input.name,
      tokenHash: hash,
      prefix,
      canWrite: input.canWrite,
      areas: input.areas,
      expiresAt: input.expiresInDays === null ? null : new Date(now.getTime() + input.expiresInDays * DAY_MS),
    },
    select: { id: true },
  });
  return { id: row.id, token };
}

export async function listApiTokens(userId: string): Promise<ApiTokenView[]> {
  const rows = await db.apiToken.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    canWrite: r.canWrite,
    areas: toAreas(r.areas),
    createdAt: r.createdAt,
    lastUsedAt: r.lastUsedAt,
    expiresAt: r.expiresAt,
    revokedAt: r.revokedAt,
  }));
}

export async function revokeApiToken(userId: string, id: string, now: Date = new Date()): Promise<void> {
  await db.apiToken.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: now } });
}

/**
 * Resolve an /api/mcp bearer to who it acts for; null for anything missing, unknown, revoked or expired.
 * fern_ tokens are API tokens; anything else is tried as an OAuth access token.
 */
export async function authenticateBearer(bearer: string | null, now: Date = new Date()): Promise<McpAuth | null> {
  if (!bearer) return null;
  if (bearer.startsWith(TOKEN_PREFIX)) return authenticateApiToken(bearer, now);
  return resolveOAuthAccess(bearer, now);
}

async function authenticateApiToken(bearer: string, now: Date): Promise<McpAuth | null> {
  const row = await db.apiToken.findUnique({ where: { tokenHash: hashToken(bearer) } });
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now)) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_MS) {
    // updateMany, not update: a token deleted or revoked since the lookup counts 0 instead of throwing.
    const { count } = await db.apiToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { lastUsedAt: now } });
    if (count === 0) return null;
  }
  return { userId: row.userId, canWrite: row.canWrite, areas: toAreas(row.areas), key: { tokenId: row.id } };
}
