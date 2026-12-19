import { describe, expect, it } from "vitest";
import {
  CODEX_LOGIN_COMMAND, CODEX_TOKEN_ENV, CODEX_TOKEN_PROMPT_POWERSHELL, CODEX_TOKEN_PROMPT_UNIX, codexTokenCommand, mcpCommand, mcpOAuthCommand,
} from "./mcp-command";

describe("mcpCommand", () => {
  it("builds the exact claude mcp add line", () => {
    expect(mcpCommand("https://fern.app", "fern_abc")).toBe(
      'claude mcp add --transport http fern https://fern.app/api/mcp --header "Authorization: Bearer fern_abc"',
    );
  });
  it("ignores a trailing slash on the origin", () => {
    expect(mcpCommand("http://localhost:3000/", "fern_x")).toContain("http://localhost:3000/api/mcp ");
  });
});

describe("mcpOAuthCommand", () => {
  it("builds the exact claude mcp add line with no secret", () => {
    expect(mcpOAuthCommand("https://fern.app")).toBe("claude mcp add --transport http fern https://fern.app/api/mcp");
  });
  it("ignores trailing slashes on the origin", () => {
    expect(mcpOAuthCommand("http://localhost:3000//")).toBe("claude mcp add --transport http fern http://localhost:3000/api/mcp");
  });
});

describe("Codex commands", () => {
  it("adds the OAuth sign-in line for Codex and leaves Claude's alone", () => {
    expect(mcpOAuthCommand("https://fern.app/", "codex")).toBe("codex mcp add fern --url https://fern.app/api/mcp");
    expect(mcpOAuthCommand("https://fern.app", "claude")).toBe("claude mcp add --transport http fern https://fern.app/api/mcp");
  });
  it("names the login command and the token variable", () => {
    expect(CODEX_LOGIN_COMMAND).toBe("codex mcp login fern");
    expect(CODEX_TOKEN_ENV).toBe("FERN_MCP_TOKEN");
  });
  it("builds the token command from the variable name, with no secret", () => {
    expect(codexTokenCommand("http://localhost:3000//")).toBe(
      "codex mcp add fern --url http://localhost:3000/api/mcp --bearer-token-env-var FERN_MCP_TOKEN",
    );
  });
  it("hides the token while it is typed or pasted", () => {
    expect(CODEX_TOKEN_PROMPT_UNIX).toBe("read -rs FERN_MCP_TOKEN && export FERN_MCP_TOKEN");
    expect(CODEX_TOKEN_PROMPT_POWERSHELL).toBe("$env:FERN_MCP_TOKEN = Read-Host -MaskInput");
  });
});
