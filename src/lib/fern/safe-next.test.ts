import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNext("/pages/abc")).toBe("/pages/abc");
    expect(safeNext("/settings?calendar=1#x")).toBe("/settings?calendar=1#x");
  });
  it("falls back for anything that could leave the site or loop", () => {
    for (const bad of [null, undefined, "", "today", "https://evil.test", "//evil.test", "/\\evil.test", "/%5Cevil", "\\\\evil", "javascript:alert(1)", "/auth", "/auth/reset?token=x", "/a\nb", "/" + "a".repeat(4096)]) {
      expect(safeNext(bad), String(bad)).toBe(bad === "/%5Cevil" ? "/%5Cevil" : "/today");
    }
  });
  it("keeps a long signed OAuth consent request whole, with its encoded characters and repeated keys", () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: "a".repeat(32),
      redirect_uri: "http://127.0.0.1:53682/callback",
      scope: "mcp:read mcp:write area:sleep area:money area:vault area:pages offline_access",
      state: "s".repeat(43),
      code_challenge: "c".repeat(43),
      code_challenge_method: "S256",
      resource: "https://fern.example.com/api/mcp",
      prompt: "consent",
      exp: "1765300000",
      ba_iat: "1765299400000",
    });
    for (const k of [...query.keys(), "ba_param"].sort()) query.append("ba_param", k);
    query.set("sig", "x+y/z=" + "q".repeat(40));
    const next = `/oauth/consent?${query}`;
    expect(next.length).toBeGreaterThan(512);
    expect(safeNext(next)).toBe(next);
    expect(safeNext("/" + "a".repeat(5000))).toBe("/today");
  });
  it("uses the given fallback", () => {
    expect(safeNext("//x", "/welcome")).toBe("/welcome");
  });
});
