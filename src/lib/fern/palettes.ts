import { z } from "zod";

export const PALETTE_KEYS = ["fern", "paper", "midnight", "forest", "mono", "sunset"] as const;
export type PaletteKey = (typeof PALETTE_KEYS)[number];

/** The colours a palette sets, per mode. Names match the CSS custom properties in fern.css. */
export type PaletteColors = {
  bg: string;
  "bg-soft": string;
  "bg-hover": string;
  line: string;
  text: string;
  "text-2": string;
  "text-3": string;
  accent: string;
  "accent-ink": string;
  "accent-soft": string;
};

export type Palette = { label: string; vibe: string; light: PaletteColors; dark: PaletteColors };

/**
 * Fern's full themes. Each ships a light and a dark variant, so the Light / Dark / System setting keeps working.
 * Fern is the brand default and is the stylesheet's own colours: it sets nothing.
 */
export const PALETTES: Record<PaletteKey, Palette> = {
  fern: {
    label: "Fern",
    vibe: "Clean white and violet",
    light: { bg: "#ffffff", "bg-soft": "#f8f6fa", "bg-hover": "#f0ecf5", line: "#e8e4ee", text: "#2f2e2a", "text-2": "#6f6e69", "text-3": "#9a9893", accent: "#7a2fc2", "accent-ink": "#ffffff", "accent-soft": "#f1e8fa" },
    dark: { bg: "#18161c", "bg-soft": "#1f1c25", "bg-hover": "#2a2631", line: "#322e3b", text: "#ebebe9", "text-2": "#9b9a97", "text-3": "#6e6d6a", accent: "#b58af0", "accent-ink": "#1a0e2a", "accent-soft": "#2b2040" },
  },
  paper: {
    label: "Paper",
    vibe: "Warm cream and terracotta",
    light: { bg: "#fbf7ef", "bg-soft": "#f3ede0", "bg-hover": "#ece4d3", line: "#e3d9c4", text: "#2b2620", "text-2": "#6b6355", "text-3": "#8a806e", accent: "#a84a22", "accent-ink": "#ffffff", "accent-soft": "#f6e4d8" },
    dark: { bg: "#1c1914", "bg-soft": "#24201a", "bg-hover": "#2e2921", line: "#3a342a", text: "#ece6da", "text-2": "#a39a89", "text-3": "#7a7262", accent: "#e08a5f", "accent-ink": "#1f120a", "accent-soft": "#3a2a1f" },
  },
  midnight: {
    label: "Midnight",
    vibe: "Cool blue-black, daylight blue by day",
    light: { bg: "#f7f9fc", "bg-soft": "#eef2f8", "bg-hover": "#e4eaf4", line: "#d9e0ec", text: "#1b2333", "text-2": "#5a6578", "text-3": "#7f8a9e", accent: "#1d4ed8", "accent-ink": "#ffffff", "accent-soft": "#e3ecff" },
    dark: { bg: "#0d1117", "bg-soft": "#131a24", "bg-hover": "#1b2433", line: "#243044", text: "#e6edf6", "text-2": "#93a1b5", "text-3": "#6a7890", accent: "#6ea0ff", "accent-ink": "#07111f", "accent-soft": "#16284a" },
  },
  forest: {
    label: "Forest",
    vibe: "Soft green-grey with a leaf accent",
    light: { bg: "#f6f8f4", "bg-soft": "#edf1ea", "bg-hover": "#e2e9de", line: "#d6dfd1", text: "#1f2a22", "text-2": "#5b6a5f", "text-3": "#7f8d83", accent: "#276b43", "accent-ink": "#ffffff", "accent-soft": "#dff0e6" },
    dark: { bg: "#121a15", "bg-soft": "#18221c", "bg-hover": "#202c25", line: "#2b3a31", text: "#e4ece6", "text-2": "#9aab9f", "text-3": "#708275", accent: "#5fc58a", "accent-ink": "#0a1a10", "accent-soft": "#1c3326" },
  },
  mono: {
    label: "Mono",
    vibe: "Black, white and grey",
    light: { bg: "#ffffff", "bg-soft": "#f5f5f5", "bg-hover": "#ebebeb", line: "#e0e0e0", text: "#111111", "text-2": "#606060", "text-3": "#8a8a8a", accent: "#111111", "accent-ink": "#ffffff", "accent-soft": "#ececec" },
    dark: { bg: "#0e0e0e", "bg-soft": "#161616", "bg-hover": "#1f1f1f", line: "#2a2a2a", text: "#f2f2f2", "text-2": "#9a9a9a", "text-3": "#6f6f6f", accent: "#f2f2f2", "accent-ink": "#0e0e0e", "accent-soft": "#262626" },
  },
  sunset: {
    label: "Sunset",
    vibe: "Peachy cream and burnt orange",
    light: { bg: "#fffaf6", "bg-soft": "#fdf1e8", "bg-hover": "#fae6d8", line: "#f2dccb", text: "#3a2420", "text-2": "#7a5a52", "text-3": "#977b73", accent: "#b03a0a", "accent-ink": "#ffffff", "accent-soft": "#ffe8dc" },
    dark: { bg: "#1d1416", "bg-soft": "#271a1d", "bg-hover": "#332226", line: "#43302f", text: "#f4e6e1", "text-2": "#b49a93", "text-3": "#8a746e", accent: "#ff8a5c", "accent-ink": "#2a0f06", "accent-soft": "#432219" },
  },
};

/** The id of the <style> the signed-in layout renders, so a pick in Settings can swap it without a reload. */
export const PALETTE_STYLE_ID = "fern-palette";

const paletteSchema = z.enum(PALETTE_KEYS);

/** Validates an untrusted palette key. Throws on anything outside the allowlist. */
export function parsePalette(raw: unknown): PaletteKey {
  return paletteSchema.parse(raw);
}

/** A stored palette key, or Fern when it is missing or unknown. */
export function cleanPalette(stored: string | null | undefined): PaletteKey {
  return (PALETTE_KEYS as readonly string[]).includes(stored ?? "") ? (stored as PaletteKey) : "fern";
}

function vars(colors: PaletteColors): string {
  return (Object.keys(colors) as (keyof PaletteColors)[]).map((k) => `--${k}:${colors[k]};`).join("");
}

/**
 * CSS that re-colours the signed-in app with a palette. It sets the same custom properties as fern.css,
 * on the root, so dialogs, toasts and other layers outside #app follow too. Only the signed-in layout renders it,
 * so the landing page, auth pages and brand stay as they are. Values come only from the fixed table above.
 * The dark rules mirror fern.css: an explicit data-theme="dark", or the system setting when none is picked.
 */
export function paletteCss(key: PaletteKey): string {
  if (key === "fern") return "";
  const { light, dark } = PALETTES[key];
  return [
    `:root{${vars(light)}}`,
    `:root[data-theme="dark"]{${vars(dark)}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${vars(dark)}}}`,
  ].join("\n");
}
