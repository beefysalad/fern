import { describe, expect, it } from "vitest";
import { cleanPalette, PALETTE_KEYS, PALETTES, paletteCss, parsePalette, type PaletteColors } from "./palettes";

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const MODES = ["light", "dark"] as const;
const cases = PALETTE_KEYS.flatMap((key) => MODES.map((mode) => [key, mode, PALETTES[key][mode]] as const));

describe("palettes", () => {
  it("lists every key once, with a table entry each", () => {
    expect(new Set(PALETTE_KEYS).size).toBe(PALETTE_KEYS.length);
    expect(Object.keys(PALETTES).sort()).toEqual([...PALETTE_KEYS].sort());
  });

  it.each(cases)("%s %s: every colour is a plain #rrggbb hex", (_k, _m, colors: PaletteColors) => {
    for (const value of Object.values(colors)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(cases)("%s %s: body text, secondary text and links are readable on the background", (_k, _m, c: PaletteColors) => {
    expect(contrast(c.text, c.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(c["text-2"], c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.accent, c.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases)("%s %s: text on the soft surfaces and on buttons is readable", (_k, _m, c: PaletteColors) => {
    expect(contrast(c.text, c["bg-soft"])).toBeGreaterThanOrEqual(7);
    expect(contrast(c.text, c["bg-hover"])).toBeGreaterThanOrEqual(7);
    expect(contrast(c["accent-ink"], c.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.accent, c["accent-soft"])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases)("%s %s: surfaces step apart from the background", (_k, _m, c: PaletteColors) => {
    expect(c["bg-soft"]).not.toBe(c.bg);
    expect(c["bg-hover"]).not.toBe(c["bg-soft"]);
    expect(c.line).not.toBe(c.bg);
  });
});

describe("paletteCss", () => {
  it("is empty for Fern, so the stylesheet's own colours stand", () => {
    expect(paletteCss("fern")).toBe("");
  });

  it("sets light on the root, then dark for data-theme and for the system setting", () => {
    const css = paletteCss("forest");
    expect(css).toContain(`:root{--bg:${PALETTES.forest.light.bg};`);
    expect(css).toContain(`:root[data-theme="dark"]{--bg:${PALETTES.forest.dark.bg};`);
    expect(css).toContain(`@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:${PALETTES.forest.dark.bg};`);
  });

  it("covers the whole root, so layers outside #app follow, and never the landing selectors", () => {
    const css = paletteCss("paper");
    expect(css).not.toContain("#app");
    expect(css).not.toContain("#landing");
  });

  it.each(PALETTE_KEYS.filter((k) => k !== "fern"))("%s: sets every colour in both modes", (key) => {
    const css = paletteCss(key);
    for (const name of Object.keys(PALETTES[key].light)) {
      expect(css.split(`--${name}:`).length - 1).toBe(3);
    }
  });
});

describe("parsePalette / cleanPalette", () => {
  it("accepts every key and rejects the rest", () => {
    for (const key of PALETTE_KEYS) expect(parsePalette(key)).toBe(key);
    for (const bad of ["neon", "", "FERN", null, 3, "paper; x"]) expect(() => parsePalette(bad)).toThrow();
  });

  it("falls back to Fern for a stored value it does not know", () => {
    expect(cleanPalette("midnight")).toBe("midnight");
    expect(cleanPalette("retired-theme")).toBe("fern");
    expect(cleanPalette(null)).toBe("fern");
    expect(cleanPalette(undefined)).toBe("fern");
  });
});
