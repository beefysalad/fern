import { BRANDS, type BrandEntry } from "./brand-data";

export { BRANDS };
export type { BrandEntry };

export type BrandMarkData = {
  /** True when the name matched a catalogue brand, false for a custom name. */
  known: boolean;
  /** SVG path for a 24x24 viewBox, or null to draw the initial instead. */
  path: string | null;
  label: string;
  /** Full-colour logo under public/brands, or null to draw the path or initial. */
  logo: string | null;
  bg: string;
  ink: string;
};

const norm = (text: string) => text.toLowerCase().replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, " ").trim();
const KEYS = BRANDS.map((brand) => ({ brand, keys: [brand.name, ...brand.aliases].map(norm) }));
/** Brands that look right with their own tile colours instead of the default brand-colour fill. */
const TILES: Record<string, { bg: string; ink: string }> = {
  Netflix: { bg: "#000000", ink: "#E50914" },
};
/** Brands with a full-colour logo file, by catalogue name. */
export const LOGOS: Record<string, string> = {
  Gmail: "google-gmail", Google: "google-icon", Facebook: "facebook", Messenger: "messenger", 
  TikTok: "tiktok-icon", Discord: "discord-icon", PayPal: "paypal", "X (Twitter)": "x", Netflix: "netflix-icon",
  Spotify: "spotify-icon", GitHub: "github-icon",
};
const PALETTE = ["7A2FC2", "0F7B6C", "B7791F", "D44C47", "2383E2", "9065B0", "D9730D", "4A9EF0"];

function luminance(hex: string) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Finds the catalogue brand a subscription name refers to, so "Netflix (shared)" still gets the Netflix logo. */
export function findBrand(name: string): BrandEntry | null {
  const text = " " + norm(name) + " ";
  let best: BrandEntry | null = null, bestLength = 0;
  for (const { brand, keys } of KEYS) {
    for (const key of keys) {
      if (key.length > bestLength && text.includes(" " + key + " ")) { best = brand; bestLength = key.length; }
    }
  }
  return best;
}

export function brandMark(name: string): BrandMarkData {
  const brand = findBrand(name);
  const initial = (name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  let hash = 0;
  for (const ch of name.trim().toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  const hex = brand ? brand.hex : PALETTE[hash % PALETTE.length];
  const lum = luminance(hex);
  const tile = brand ? TILES[brand.name] : undefined;
  return {
    known: !!brand,
    path: brand?.path ?? null,
    logo: brand && LOGOS[brand.name] ? `/brands/${LOGOS[brand.name]}.svg` : null,
    label: brand ? (brand.mark ?? brand.name[0].toUpperCase()) : initial,
    // Near-black brands (Notion, Vercel) would vanish on a dark page, so they get a lifted tile.
    bg: tile?.bg ?? (lum < 0.08 ? "#2a2830" : "#" + hex),
    ink: tile?.ink ?? (lum > 0.55 ? "#141318" : "#ffffff"),
  };
}
