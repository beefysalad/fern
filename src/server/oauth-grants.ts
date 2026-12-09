import "server-only";
import { getOAuthProviderApi, type OAuthOptions, type Scope } from "@better-auth/oauth-provider";
import type { GenericEndpointContext } from "better-auth";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import type { McpArea } from "@/lib/fern/api-token";
import { scopesToAccess } from "@/lib/fern/mcp-scopes";
import type { McpAuth } from "@/server/api-tokens";
import { mcpResource } from "@/server/mcp-oauth";

/** An app the user approved on the consent page, as Settings shows it. Holds no token values. */
export type OAuthGrantView = {
  id: string;
  clientName: string;
  canWrite: boolean;
  areas: McpArea[];
  createdAt: Date;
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

/** The apps a user has approved, newest first. */
export async function listOAuthGrants(userId: string): Promise<OAuthGrantView[]> {
  const grants = await db.oauthConsent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, scopes: true, createdAt: true, client: { select: { name: true } } },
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
    ...scopesToAccess(g.scopes),
    createdAt: g.createdAt,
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
    const owned = { userId, clientId: grant.clientId };
    await tx.oauthAccessToken.deleteMany({ where: owned });
    await tx.oauthRefreshToken.deleteMany({ where: owned });
    await tx.oauthConsent.deleteMany({ where: owned });
    return true;
  });
}
