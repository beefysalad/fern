import "server-only";
import { MCP_SCOPES } from "@/lib/fern/mcp-scopes";

/**
 * Addresses for MCP OAuth, all built from BETTER_AUTH_URL: if Fern runs behind a proxy that changes the host,
 * that variable is the one place to fix.
 */
function origin(): string {
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!baseURL) throw new Error("BETTER_AUTH_URL is required");
  return new URL(baseURL).origin;
}

/** The protected resource: the `resource=` value clients send and the audience of the tokens issued for it. */
export const mcpResource = () => `${origin()}/api/mcp`;

/**
 * The authorization server's issuer. Without the JWT plugin the provider uses Better Auth's base URL, which
 * includes the /api/auth base path, so its RFC 8414 metadata lives at /.well-known/oauth-authorization-server/api/auth.
 */
export const oauthIssuer = () => `${origin()}/api/auth`;

/** RFC 9728 metadata address for /api/mcp (the path-suffixed form MCP clients ask for first). */
export const mcpResourceMetadataUrl = () => `${origin()}/.well-known/oauth-protected-resource/api/mcp`;

/** Everything a client may ask for: Fern's scopes plus offline_access, without which the provider issues no refresh token. */
export const OAUTH_SCOPES = [...MCP_SCOPES, "offline_access"];

/** What a 401 from /api/mcp tells a client, so it can find the authorization server and start sign-in. */
export const mcpChallenge = () => `Bearer resource_metadata="${mcpResourceMetadataUrl()}"`;

/** The RFC 9728 protected-resource metadata document for /api/mcp. */
export function protectedResourceMetadata() {
  return {
    resource: mcpResource(),
    authorization_servers: [oauthIssuer()],
    scopes_supported: OAUTH_SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "Fern",
  };
}
