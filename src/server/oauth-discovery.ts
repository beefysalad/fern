import "server-only";
import { connection } from "next/server";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { protectedResourceMetadata } from "@/server/mcp-oauth";

// Discovery documents MCP clients read before signing in. Public, and outside src/proxy.ts's matcher.
// connection() keeps them out of build-time prerendering: they are built from BETTER_AUTH_URL at request time.

const METADATA_HEADERS = { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" };

/** RFC 9728 protected-resource metadata for /api/mcp. */
export async function getProtectedResourceMetadata(): Promise<Response> {
  await connection();
  return Response.json(protectedResourceMetadata(), { headers: METADATA_HEADERS });
}

const authServerMetadata = oauthProviderAuthServerMetadata(auth, { headers: METADATA_HEADERS });

/** RFC 8414 authorization-server metadata, as the plugin builds it. */
export async function getAuthorizationServerMetadata(request: Request): Promise<Response> {
  await connection();
  return authServerMetadata(request);
}
