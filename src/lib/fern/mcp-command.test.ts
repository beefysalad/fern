import { describe, expect, it } from "vitest";
import { mcpCommand, mcpOAuthCommand } from "./mcp-command";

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
