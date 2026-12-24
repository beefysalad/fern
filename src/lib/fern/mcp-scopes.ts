import { MCP_AREAS, type McpArea } from "./api-token-shape";

/** OAuth scopes an assistant can be granted. They mirror an API token's choices: read or read and write, plus the areas. */
export const MCP_SCOPES = ["mcp:read", "mcp:write", "area:sleep", "area:money", "area:vault", "area:pages", "area:projects"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/** What a set of granted scopes allows. Unknown scopes are ignored, and no area scope means no areas. */
export function scopesToAccess(scopes: string[]): { canWrite: boolean; areas: McpArea[] } {
  const granted = new Set(scopes);
  return {
    canWrite: granted.has("mcp:write"),
    areas: MCP_AREAS.filter((area) => granted.has(`area:${area}`)),
  };
}

/** The scopes for an access choice; mcp:read is always included. */
export function accessToScopes(access: { canWrite: boolean; areas: McpArea[] }): McpScope[] {
  const scopes: McpScope[] = ["mcp:read"];
  if (access.canWrite) scopes.push("mcp:write");
  for (const area of MCP_AREAS) if (access.areas.includes(area)) scopes.push(`area:${area}`);
  return scopes;
}
