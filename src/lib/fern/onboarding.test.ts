import { describe, expect, it } from "vitest";
import { ACCENT_KEYS, accentCss, parseOnboarding } from "@/lib/fern/onboarding";

const valid = { name: "Patrick", accent: "teal", avatar: "leaf", comingFrom: "fresh", useFor: ["work", "home"] };

describe("parseOnboarding", () => {
  it("trims the name", () => {
    expect(parseOnboarding({ ...valid, name: "  Patrick " }).name).toBe("Patrick");
  });

  it("accepts a null comingFrom", () => {
    expect(parseOnboarding({ ...valid, comingFrom: null }).comingFrom).toBeNull();
  });

  it("collapses duplicate useFor values", () => {
    expect(parseOnboarding({ ...valid, useFor: ["work", "work", "home"] }).useFor).toEqual(["work", "home"]);
  });

  it.each([
    ["an empty name", { name: "" }],
    ["a whitespace-only name", { name: "   " }],
    ["an 81 character name", { name: "a".repeat(81) }],
    ["an unknown accent", { accent: "neon" }],
    ["an unknown avatar", { avatar: "skull" }],
    ["an unknown comingFrom", { comingFrom: "elsewhere" }],
    ["an unknown useFor", { useFor: ["gym"] }],
  ])("rejects %s", (_label, patch) => {
    expect(() => parseOnboarding({ ...valid, ...patch })).toThrow();
  });
});

describe("accentCss", () => {
  it("emits nothing for the default violet accent", () => {
    expect(accentCss("violet")).toBe("");
  });

  it("scopes overrides to #app for light, dark and system themes", () => {
    const css = accentCss("teal");
    expect(css).toContain("#app");
    expect(css).toContain("--accent:");
    expect(css).toContain('data-theme="dark"');
    expect(css).toContain("prefers-color-scheme:dark");
  });

  it("keeps the logo mark violet, with a readable glyph, in light and dark", () => {
    const css = accentCss("rose");
    expect(css).toMatch(/#app \.logo-mark\{[^}]*#7a2fc2[^}]*#f6f1e8/);
    expect(css).toMatch(/data-theme="dark"\] #app \.logo-mark\{[^}]*#b58af0[^}]*#1a0e2a/);
    expect(css).toMatch(/prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\) #app \.logo-mark\{[^}]*#b58af0/);
  });

  it("never emits anything that could close the style tag", () => {
    for (const key of ACCENT_KEYS) expect(accentCss(key).toLowerCase()).not.toContain("</style");
  });
});
