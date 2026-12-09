/** The one-line command that connects Claude Code to Fern with a freshly made token. */
export function mcpCommand(origin: string, token: string): string {
  return `claude mcp add --transport http fern ${origin.replace(/\/+$/, "")}/api/mcp --header "Authorization: Bearer ${token}"`;
}

/** The command that connects Claude Code through OAuth. It holds no secret, so it can be shown as text. */
export function mcpOAuthCommand(origin: string): string {
  return `claude mcp add --transport http fern ${origin.replace(/\/+$/, "")}/api/mcp`;
}
