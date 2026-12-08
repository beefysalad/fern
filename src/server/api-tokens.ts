import "server-only";
import { db } from "@/lib/db";
import { hashToken, MCP_AREAS, newToken, TOKEN_PREFIX, type McpArea } from "@/lib/fern/api-token";

export type TokenAuth = { tokenId: string; userId: string; canWrite: boolean; areas: McpArea[] };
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

/** Resolve a bearer token to who it acts for; null for anything missing, unknown, revoked or expired. */
export async function authenticateToken(bearer: string | null, now: Date = new Date()): Promise<TokenAuth | null> {
  if (!bearer || !bearer.startsWith(TOKEN_PREFIX)) return null;
  const row = await db.apiToken.findUnique({ where: { tokenHash: hashToken(bearer) } });
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now)) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_MS) {
    // updateMany, not update: a token deleted or revoked since the lookup counts 0 instead of throwing.
    const { count } = await db.apiToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { lastUsedAt: now } });
    if (count === 0) return null;
  }
  return { tokenId: row.id, userId: row.userId, canWrite: row.canWrite, areas: toAreas(row.areas) };
}
