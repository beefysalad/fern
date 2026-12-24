import { describe, expect, it } from "vitest";
import { MCP_SCOPES, accessToScopes, scopesToAccess } from "./mcp-scopes";

describe("MCP scopes", () => {
  it("names the seven Fern scopes", () => {
    expect(MCP_SCOPES).toEqual(["mcp:read", "mcp:write", "area:sleep", "area:money", "area:vault", "area:pages", "area:projects"]);
  });

  it("reads mcp:read alone as read-only with no areas", () => {
    expect(scopesToAccess(["mcp:read"])).toEqual({ canWrite: false, areas: [] });
  });

  it("grants write only with mcp:write, and ignores scopes it does not know", () => {
    expect(scopesToAccess(["mcp:read", "mcp:write", "area:sleep", "bogus"])).toEqual({ canWrite: true, areas: ["sleep"] });
    expect(scopesToAccess(["offline_access", "area:everything", "write"])).toEqual({ canWrite: false, areas: [] });
  });

  it("keeps areas in Fern's order without repeats", () => {
    expect(scopesToAccess(["area:pages", "area:sleep", "area:pages"]).areas).toEqual(["sleep", "pages"]);
  });

  it("always includes mcp:read when turning access back into scopes", () => {
    expect(accessToScopes({ canWrite: false, areas: [] })).toEqual(["mcp:read"]);
    expect(accessToScopes({ canWrite: true, areas: ["money", "vault"] })).toEqual(["mcp:read", "mcp:write", "area:money", "area:vault"]);
  });

  it("round-trips every access through scopes", () => {
    for (const canWrite of [false, true]) {
      for (const areas of [[], ["sleep"], ["money", "pages"], ["sleep", "money", "vault", "pages", "projects"]] as const) {
        const access = { canWrite, areas: [...areas] };
        expect(scopesToAccess(accessToScopes(access))).toEqual(access);
      }
    }
  });
});
