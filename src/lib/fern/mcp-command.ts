import type { Assistant } from "./assistant";

const base = (origin: string) => `${origin.replace(/\/+$/, "")}/api/mcp`;

/** The one-line command that connects Claude Code to Fern with a freshly made token. */
export function mcpCommand(origin: string, token: string): string {
  return `claude mcp add --transport http fern ${base(origin)} --header "Authorization: Bearer ${token}"`;
}

/** The command that connects an assistant through OAuth. It holds no secret, so it can be shown as text. */
export function mcpOAuthCommand(origin: string, assistant: Assistant = "claude"): string {
  return assistant === "codex" ? `codex mcp add fern --url ${base(origin)}` : `claude mcp add --transport http fern ${base(origin)}`;
}

/** Codex normally opens the browser to sign in when it is added. This signs in again, or after a skipped sign-in. */
export const CODEX_LOGIN_COMMAND = "codex mcp login fern";

/** The environment variable Codex reads the token from. */
export const CODEX_TOKEN_ENV = "FERN_MCP_TOKEN";

/** The Codex command that reads the token from the environment. It names the variable, not the token, so it holds no secret. */
export function codexTokenCommand(origin: string): string {
  return `codex mcp add fern --url ${base(origin)} --bearer-token-env-var ${CODEX_TOKEN_ENV}`;
}

/** Sets the token variable from a hidden prompt, so the token never lands in shell history. Mac and Linux. */
export const CODEX_TOKEN_PROMPT_UNIX = `read -rs ${CODEX_TOKEN_ENV} && export ${CODEX_TOKEN_ENV}`;

/** The same for PowerShell 7.2 or newer. */
export const CODEX_TOKEN_PROMPT_POWERSHELL = `$env:${CODEX_TOKEN_ENV} = Read-Host -MaskInput`;
