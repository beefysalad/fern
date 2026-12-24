import { describe, expect, it } from "vitest";
import { EXPIRY_DAYS, hashToken, MCP_AREAS, newToken, TOKEN_PREFIX } from "./api-token";

describe("api token", () => {
  it("makes a fern_ token with 43+ base64url characters and its hash and prefix", () => {
    const { token, hash, prefix } = newToken();
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(token.slice(TOKEN_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(hashToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
    expect(prefix).toBe(token.slice(0, 8));
  });
  it("never repeats", () => {
    expect(newToken().token).not.toBe(newToken().token);
  });
  it("exposes the areas and expiry choices", () => {
    expect(MCP_AREAS).toEqual(["sleep", "money", "vault", "pages", "projects"]);
    expect(EXPIRY_DAYS).toEqual([30, 90, null]);
  });
});
