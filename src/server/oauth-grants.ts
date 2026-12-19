import "server-only";
import { getOAuthProviderApi, type OAuthOptions, type Scope } from "@better-auth/oauth-provider";
import type { GenericEndpointContext } from "better-auth";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import type { McpArea } from "@/lib/fern/api-token";
import { scopesToAccess } from "@/lib/fern/mcp-scopes";
import type { McpAuth } from "@/server/api-tokens";
import { callLockKey } from "@/server/mcp-audit";
import { mcpResource } from "@/server/mcp-oauth";
import { idleCutoff, THIS_COMPUTER } from "@/lib/fern/connections";
import type { Prisma } from "@/generated/prisma/client";

/** An app the user approved on the consent page, as Settings shows it. Holds no token values. */
export type OAuthGrantView = {
  id: string;
  clientName: string;
  /** False when the client declared no name, so `clientName` is a placeholder. */
  named: boolean;
  canWrite: boolean;
  areas: McpArea[];
  createdAt: Date;
  /** The later of createdAt and updatedAt: approving again updates the same record in place. */
  approvedAt: Date;
  /** Sorted hosted hostnames the client returns to, plus "this computer" when any return address is loopback. */
  via: string[];
  /** The newest audited tool call through this grant; null if it has made none (tools/list is not audited). */
  lastUsedAt: Date | null;
};

// Opaque access tokens are 32 characters; anything far longer is not one, so it is not worth hashing.
const MAX_BEARER = 512;

/**
 * The stored lookup key for an access token, computed by the provider itself (`hashToken`, the same hash it persists),
 * so this follows its `storeTokens` setting instead of re-implementing the hash.
 */
async function storedAccessTokenKey(token: string): Promise<string> {
  const context = await auth.$context;
  const plugin = context.getPlugin("oauth-provider") as { options: OAuthOptions<Scope[]> } | null;
  if (!plugin) throw new Error("oauth-provider plugin is not configured");
  // hashToken reads only the plugin options; the context is passed because the API is bound to one.
  return getOAuthProviderApi({ context } as unknown as GenericEndpointContext, plugin.options).hashToken(token, "access_token");
}

/**
 * Resolve an OAuth access token to who it acts for, or null. Every call reads the database: the token must exist, be
 * unrevoked, unexpired and bound to /api/mcp; its client must exist and be enabled; and the user's consent for that
 * client (the grant) must still exist, so revoking a grant takes effect on the next call. The browser session is not
 * consulted: signing out of Fern does not end a grant.
 *
 * Access is what both the token and the current consent carry, so neither a stale token nor a narrowed consent widens it.
 */
export async function resolveOAuthAccess(bearer: string, now: Date = new Date()): Promise<McpAuth | null> {
  if (!bearer || bearer.length > MAX_BEARER) return null;
  const token = await db.oauthAccessToken.findUnique({
    where: { token: await storedAccessTokenKey(bearer) },
    select: { userId: true, clientId: true, scopes: true, resources: true, expiresAt: true, revoked: true, client: { select: { disabled: true } } },
  });
  if (!token || !token.userId || token.revoked || token.expiresAt <= now) return null;
  // A client may leave resource= out; such a token is not for /api/mcp.
  if (!token.resources.includes(mcpResource())) return null;
  if (token.client.disabled) return null;

  const grant = await db.oauthConsent.findFirst({
    where: { userId: token.userId, clientId: token.clientId },
    orderBy: { createdAt: "asc" },
    select: { id: true, scopes: true },
  });
  if (!grant) return null;

  const granted = token.scopes.filter((s) => grant.scopes.includes(s));
  if (!granted.includes("mcp:read")) return null;
  return { userId: token.userId, ...scopesToAccess(granted), key: { grantId: grant.id } };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Where a client returns to, as a display class: hosted hostnames (sorted, unique) and a marker for loopback. Bad URIs are ignored. */
function returnAddresses(redirectUris: string[]): string[] {
  const hosts = new Set<string>();
  let local = false;
  for (const uri of redirectUris) {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    const host = url.hostname.toLowerCase();
    if (!host) continue;
    if (LOOPBACK_HOSTS.has(host)) local = true;
    else hosts.add(host);
  }
  return [...[...hosts].sort(), ...(local ? [THIS_COMPUTER] : [])];
}

/** The apps a user has approved, newest first. */
export async function listOAuthGrants(userId: string): Promise<OAuthGrantView[]> {
  const grants = await db.oauthConsent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, scopes: true, createdAt: true, updatedAt: true, client: { select: { name: true, redirectUris: true } } },
  });
  if (grants.length === 0) return [];
  const used = await db.mcpCall.groupBy({
    by: ["oauthGrantId"],
    where: { oauthGrantId: { in: grants.map((g) => g.id) } },
    _max: { at: true },
  });
  const lastUsed = new Map(used.map((u) => [u.oauthGrantId, u._max.at]));
  return grants.map((g) => ({
    id: g.id,
    clientName: g.client.name?.trim() || "An app",
    named: Boolean(g.client.name?.trim()),
    ...scopesToAccess(g.scopes),
    createdAt: g.createdAt,
    approvedAt: new Date(Math.max(g.createdAt.getTime(), g.updatedAt.getTime())),
    via: returnAddresses(g.client.redirectUris),
    lastUsedAt: lastUsed.get(g.id) ?? null,
  }));
}

/**
 * Revoke one of the user's grants: the consent and all of the user's access and refresh tokens for that client go in one
 * transaction (deleting only the consent would leave the tokens working until they expire). Returns false if the grant
 * is not the user's or no longer exists. Its audit rows stay until the 30 day prune.
 */
export async function revokeOAuthGrant(userId: string, grantId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const grant = await tx.oauthConsent.findFirst({ where: { id: grantId, userId }, select: { clientId: true } });
    if (!grant) return false;
    await deleteAccess(tx, userId, grant.clientId);
    return true;
  });
}

/** Tokens and consent for one user and client; deleting only the consent would leave the tokens working. */
async function deleteAccess(tx: Prisma.TransactionClient, userId: string, clientId: string): Promise<void> {
  const owned = { userId, clientId };
  await tx.oauthAccessToken.deleteMany({ where: owned });
  await tx.oauthRefreshToken.deleteMany({ where: owned });
  await tx.oauthConsent.deleteMany({ where: owned });
}

type LockedConsent = { id: string; createdAt: Date; updatedAt: Date };

/**
 * Disconnect the listed connections that are still unused: approved strictly before the 30 day cutoff and with no recorded
 * tool call (successful or not) at or after it. One short transaction per id. It takes the grant's advisory lock (the one a
 * tool call holds while it records itself) and then locks the consent rows, and checks again under both, so a call or a
 * re-approval that got there first keeps the connection. Revoking deletes by user and client, so a sibling consent for the
 * same client that is not itself unused keeps all of them. Foreign, missing and failing ids count as kept and say nothing more.
 */
export async function disconnectUnusedGrants(
  userId: string,
  ids: string[],
  now: Date = new Date(),
): Promise<{ disconnected: number; kept: number }> {
  const unique = [...new Set(ids)];
  const cutoff = idleCutoff(now);
  let disconnected = 0;
  for (const id of unique) {
    try {
      const done = await db.$transaction(
        async (tx) => {
          const target = await tx.oauthConsent.findFirst({ where: { id, userId }, select: { clientId: true } });
          if (!target) return false;
          // Every consent this revoke would remove, locked in one fixed order so two disconnects cannot deadlock.
          const siblings = await tx.oauthConsent.findMany({ where: { userId, clientId: target.clientId }, select: { id: true } });
          const lockIds = siblings.map((s) => s.id).sort();
          for (const lockId of lockIds) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${callLockKey({ grantId: lockId })}))`;
          const rows = await tx.$queryRaw<LockedConsent[]>`
            SELECT "id", "createdAt", "updatedAt" FROM "oauthConsent"
            WHERE "userId" = ${userId} AND "clientId" = ${target.clientId} ORDER BY "id" FOR UPDATE`;
          // Something appeared or vanished since the locks were taken: not safe to judge, so keep.
          if (rows.length !== lockIds.length || rows.some((r, i) => r.id !== lockIds[i]) || !rows.some((r) => r.id === id)) return false;
          for (const row of rows) {
            const approved = Math.max(new Date(row.createdAt).getTime(), new Date(row.updatedAt).getTime());
            if (approved >= cutoff.getTime()) return false;
            if ((await tx.mcpCall.count({ where: { oauthGrantId: row.id, at: { gte: cutoff } } })) > 0) return false;
          }
          await deleteAccess(tx, userId, target.clientId);
          return true;
        },
        { maxWait: 10_000, timeout: 10_000 },
      );
      if (done) disconnected += 1;
    } catch {
      // One id failing must not undo or stop the others; it simply stays connected.
    }
  }
  return { disconnected, kept: unique.length - disconnected };
}
