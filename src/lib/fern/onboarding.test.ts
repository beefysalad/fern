import { describe, expect, it } from "vitest";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import { ACCENT_KEYS, accentCss, parseOnboarding } from "@/lib/fern/onboarding";

const valid = { name: "Patrick", accent: "teal", useFor: ["work", "home"], timeZone: "Asia/Singapore", wakeMinutes: 420, sleepNeedMinutes: 480 };

describe("parseOnboarding", () => {
  it("trims the name", () => {
    expect(parseOnboarding({ ...valid, name: "  Patrick " }).name).toBe("Patrick");
  });

  it("drops a comingFrom and a picture sent by an older client", () => {
    const parsed = parseOnboarding({ ...valid, comingFrom: "other", avatar: "leaf" });
    expect(parsed).not.toHaveProperty("comingFrom");
    expect(parsed).not.toHaveProperty("avatar");
  });

  it("fills the new fields with defaults for a client from before they existed", () => {
    const { name, accent, useFor } = valid;
    expect(parseOnboarding({ name, accent, useFor })).toMatchObject({ timeZone: "", wakeMinutes: 420, sleepNeedMinutes: 480 });
  });

  it("accepts no time zone, meaning use the browser's", () => {
    expect(parseOnboarding({ ...valid, timeZone: "" }).timeZone).toBe("");
  });

  it("keeps a chosen character, with anything not offered as the usual choice", () => {
    expect(parseOnboarding({ ...valid, homeLook: { hair: "bob", pet: "dog", glasses: "monocle", note: "x" } }).homeLook).toEqual({ ...USUAL_LOOK, hair: "bob", pet: "dog" });
  });

  it("says nothing about the character when none was chosen", () => {
    expect(parseOnboarding(valid).homeLook).toBeUndefined();
  });

  it("collapses duplicate useFor values", () => {
    expect(parseOnboarding({ ...valid, useFor: ["work", "work", "home"] }).useFor).toEqual(["work", "home"]);
  });

  it.each([
    ["an empty name", { name: "" }],
    ["a whitespace-only name", { name: "   " }],
    ["an 81 character name", { name: "a".repeat(81) }],
    ["an unknown accent", { accent: "neon" }],
    ["a character that is not one", { homeLook: "cat" }],
    ["an unknown useFor", { useFor: ["gym"] }],
    ["an unknown time zone", { timeZone: "Mars/Olympus" }],
    ["a wake time past midnight", { wakeMinutes: 1440 }],
    ["a fractional wake time", { wakeMinutes: 420.5 }],
    ["a sleep goal under 4 hours", { sleepNeedMinutes: 239 }],
    ["a sleep goal over 12 hours", { sleepNeedMinutes: 721 }],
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
