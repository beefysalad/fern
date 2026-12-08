/** The one-line command that connects Claude Code to Fern with a freshly made token. */
export function mcpCommand(origin: string, token: string): string {
  return `claude mcp add --transport http fern ${origin.replace(/\/+$/, "")}/api/mcp --header "Authorization: Bearer ${token}"`;
}
