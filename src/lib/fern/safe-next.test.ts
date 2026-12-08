import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps a path on this site, with its query and hash", () => {
    expect(safeNext("/pages/abc")).toBe("/pages/abc");
    expect(safeNext("/settings?calendar=1#x")).toBe("/settings?calendar=1#x");
  });
  it("falls back for anything that could leave the site or loop", () => {
    for (const bad of [null, undefined, "", "today", "https://evil.test", "//evil.test", "/\\evil.test", "/%5Cevil", "\\\\evil", "javascript:alert(1)", "/auth", "/auth/reset?token=x", "/a\nb", "/" + "a".repeat(600)]) {
      expect(safeNext(bad), String(bad)).toBe(bad === "/%5Cevil" ? "/%5Cevil" : "/today");
    }
  });
  it("uses the given fallback", () => {
    expect(safeNext("//x", "/welcome")).toBe("/welcome");
  });
});
