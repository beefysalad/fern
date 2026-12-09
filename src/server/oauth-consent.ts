import "server-only";
import { APIError } from "better-auth/api";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { db } from "@/lib/db";
import type { McpArea } from "@/lib/fern/api-token-shape";
import { accessToScopes, MCP_SCOPES, scopesToAccess, type McpScope } from "@/lib/fern/mcp-scopes";

/** Without this scope the provider issues no refresh token. It is never a choice on the consent page. */
const OFFLINE_ACCESS = "offline_access";

export type ConsentRequest = { clientId: string; requestedScopes: string[]; chosen: { canWrite: boolean; areas: McpArea[] } };

/**
 * What the user grants on the consent page: what they chose, cut down to what the client asked for and to Fern's
 * scopes, so it is never wider than either. `scope` is the value sent to the provider's consent endpoint: the granted
 * scopes plus offline_access when the client asked for it, so a refresh token is still issued.
 */
export async function approveConsent(userId: string, request: ConsentRequest): Promise<{ grantedScopes: McpScope[]; scope: string }> {
  if (!userId) throw new Error("Only a signed-in user can approve an app.");
  const requested = new Set(request.requestedScopes);
  const known = new Set<string>(MCP_SCOPES);
  const grantedScopes = accessToScopes(request.chosen).filter((s) => requested.has(s) && known.has(s));
  if (grantedScopes.length === 0) throw new Error("There is nothing to allow for this app.");
  const scope = [...grantedScopes, ...(requested.has(OFFLINE_ACCESS) ? [OFFLINE_ACCESS] : [])].join(" ");
  return { grantedScopes, scope };
}

export type ConsentPageData =
  | { ok: true; clientName: string; redirectHost: string; requested: { canWrite: boolean; areas: McpArea[] }; oauthQuery: string }
  | { ok: false; reason: "invalid" | "unknown-client" };

/** The consent page's query as one string, repeated keys kept (the provider signs every value). */
export function searchToQuery(search: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) params.append(key, v);
  }
  return params.toString();
}

/**
 * Reads the authorization request the provider put on the consent page's address. Only a request the provider
 * signed and that has not expired is shown: the client, the redirect and the scopes all come from it, never from
 * anything the page could be handed otherwise.
 */
export async function loadConsentRequest(oauthQuery: string): Promise<ConsentPageData> {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || !oauthQuery || oauthQuery.length > 4096) return { ok: false, reason: "invalid" };
  if (!(await verifyOAuthQueryParams(oauthQuery, secret))) return { ok: false, reason: "invalid" };
  const query = new URLSearchParams(oauthQuery);
  const clientId = query.get("client_id");
  const redirectUri = query.get("redirect_uri");
  if (!clientId || !redirectUri || !URL.canParse(redirectUri)) return { ok: false, reason: "invalid" };
  const client = await db.oauthClient.findUnique({ where: { clientId }, select: { name: true, disabled: true } });
  if (!client || client.disabled) return { ok: false, reason: "unknown-client" };
  const scopes = (query.get("scope") ?? "").split(" ").filter(Boolean);
  const { canWrite, areas } = scopesToAccess(scopes);
  const name = client.name?.trim();
  return {
    ok: true,
    clientName: name ? (name.length > 60 ? `${name.slice(0, 59)}…` : name) : "An app",
    redirectHost: new URL(redirectUri).host,
    requested: { canWrite, areas },
    oauthQuery,
  };
}

type AuthorizeCtx = { path: string; method?: string; query?: Record<string, unknown>; body?: unknown; authorizeSettings?: unknown };

/**
 * Fern's consent page is never skipped. The provider would otherwise issue a code straight away when the user already
 * approved the client for these scopes, so every authorization request reaching /oauth2/authorize is made to ask
 * (`prompt=consent`). The consent endpoint drops that prompt itself after the user clicks Allow, so approving still
 * completes. A request for no interaction at all (`prompt=none`) is refused. Forced re-login (`prompt=login`) and
 * `max_age` are dropped: the consent page already needs a signed-in user to click Allow, and the provider would
 * otherwise send them in a loop between sign-in and consent.
 *
 * This hook runs for HTTP requests and also when the provider calls its own authorize endpoint in-process (after
 * Allow on the consent endpoint, and after the Google callback). That re-entry goes through the same dispatcher, so
 * the hook sees it with the first request's method and body (the consent body, for Allow). The provider marks it
 * with `authorizeSettings`, which an HTTP request never carries; it is skipped, so the consent body is not edited and
 * the endpoint's own decision stands. The first, external request was already forced to ask.
 */
export function forceConsentPrompt(ctx: AuthorizeCtx): void {
  if (ctx.path !== "/oauth2/authorize") return;
  if ("authorizeSettings" in ctx) return;
  // The endpoint reads the form body for POST and the query for GET; change the one it reads, in place.
  const source = (ctx.method === "POST" ? ctx.body : ctx.query) as Record<string, unknown> | undefined;
  if (!source || typeof source !== "object") return;
  const prompt = typeof source.prompt === "string" ? source.prompt.split(" ").filter(Boolean) : [];
  if (prompt.includes("none")) {
    throw new APIError("BAD_REQUEST", { error: "consent_required", error_description: "Fern always asks before an app connects." });
  }
  source.prompt = "consent";
  delete source.max_age;
}
