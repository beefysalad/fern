import { randomUUID } from "node:crypto";
import { mcpResource, OAUTH_SCOPES } from "@/server/mcp-oauth";
import { testDb } from "./db";

/**
 * The OAuth provider seeds the /api/mcp resource row once per process, and resetDb empties it; this puts back the same row.
 * Tests that register clients or issue tokens call this after resetDb.
 */
export async function seedMcpResource(): Promise<void> {
  await testDb.oauthResource.upsert({
    where: { identifier: mcpResource() },
    create: { id: randomUUID(), identifier: mcpResource(), name: "Fern MCP", allowedScopes: OAUTH_SCOPES },
    update: {},
  });
}
