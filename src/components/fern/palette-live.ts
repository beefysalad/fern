import { accentCss, type AccentKey } from "@/lib/fern/onboarding";
import { PALETTE_STYLE_ID, paletteCss, type PaletteKey } from "@/lib/fern/palettes";

/** Shows a theme straight away by rewriting the layout's palette <style>; a reload renders the same CSS on the server. */
export function applyPalette(palette: PaletteKey, accent: AccentKey): void {
  const el = document.getElementById(PALETTE_STYLE_ID);
  if (el) el.textContent = [paletteCss(palette), accentCss(accent)].filter(Boolean).join("\n");
}
