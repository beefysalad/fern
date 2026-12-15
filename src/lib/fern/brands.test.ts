import { describe, expect, it } from "vitest";
import { LOGO_DATA } from "./brand-logos";
import { BRANDS, brandMark, findBrand } from "./brands";

describe("findBrand", () => {
  it("matches names and aliases regardless of case, spacing and punctuation", () => {
    expect(findBrand("netflix")?.name).toBe("Netflix");
    expect(findBrand("  SPOTIFY  ")?.name).toBe("Spotify");
    expect(findBrand("iCloud storage")?.name).toBe("iCloud+");
    expect(findBrand("Disney+")?.name).toBe("Disney+");
    expect(findBrand("youtube")?.name).toBe("YouTube Premium");
  });
  it("matches when the name carries extra words", () => {
    expect(findBrand("Netflix (shared)")?.name).toBe("Netflix");
    expect(findBrand("Claude Pro")?.name).toBe("Claude");
  });
  it("prefers the most specific match", () => {
    expect(findBrand("YouTube Music")?.name).toBe("YouTube Music");
    expect(findBrand("Google Workspace")?.name).toBe("Google Workspace");
    expect(findBrand("Apple Music")?.name).toBe("Apple Music");
  });
  it("does not match inside other words", () => {
    expect(findBrand("Maxis")).toBeNull();
    expect(findBrand("Smartphone plan")).toBeNull();
    expect(findBrand("My cool club")).toBeNull();
  });
  it("every catalogue brand finds itself", () => {
    for (const brand of BRANDS) expect(findBrand(brand.name)?.name).toBe(brand.name);
  });
});

describe("colour logos", () => {
  it("every embedded logo belongs to a catalogue brand and is a self-contained SVG", () => {
    for (const [name, uri] of Object.entries(LOGO_DATA)) {
      expect(findBrand(name)?.name).toBe(name);
      expect(uri.startsWith("data:image/svg+xml;base64,")).toBe(true);
      const svg = Buffer.from(uri.split(",")[1], "base64").toString();
      expect(svg).not.toMatch(/<script|\bhref=|url\(["']?https?:/i);
      expect(brandMark(name).logo).toBe(uri);
      expect(brandMark(name).logoKey).toBe(name);
    }
  });
  it("has none for a custom name", () => expect(brandMark("BDO savings").logo).toBeNull());
});

describe("brandMark", () => {
  it("returns the logo and tile colours for a known brand", () => {
    const mark = brandMark("Netflix");
    expect(mark).toMatchObject({ known: true, bg: "#000000", ink: "#E50914" });
    expect(mark.path).toMatch(/^[Mm]/);
  });
  it("falls back to a letter tile for a custom name, stable per name", () => {
    const a = brandMark("Local Gym Club"), b = brandMark("Local Gym Club");
    expect(a).toEqual(b);
    expect(brandMark("Kopi Subscription")).toMatchObject({ known: false, path: null, label: "K" });
    expect(brandMark("  ")).toMatchObject({ known: false, label: "?" });
  });
  it("knows common accounts for saved passwords", () => {
    expect(brandMark("Gmail work").path).toMatch(/^[Mm]/);
    expect(findBrand("Facebook")?.name).toBe("Facebook");
    expect(findBrand("Google Workspace")?.name).toBe("Google Workspace");
    expect(findBrand("twitter")?.name).toBe("X (Twitter)");
    expect(findBrand("x")).toBeNull();
    expect(brandMark("BDO savings").known).toBe(false);
  });
  it("lifts near-black brands off a dark page", () => {
    expect(brandMark("Notion").bg).toBe("#2a2830");
    expect(brandMark("Notion").ink).toBe("#ffffff");
  });
});
