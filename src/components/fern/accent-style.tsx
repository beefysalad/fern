import { PALETTE_STYLE_ID, paletteCss, type PaletteKey } from "@/lib/fern/palettes";
import { accentCss, type AccentKey } from "@/lib/fern/onboarding";

/**
 * Re-colours the signed-in dashboard only: the chosen theme first, then a non-default accent over it.
 * Public pages never render this, so they stay as designed.
 */
export function AccentStyle({ accent, palette = "fern" }: { accent: AccentKey; palette?: PaletteKey }) {
  const css = [paletteCss(palette), accentCss(accent)].filter(Boolean).join("\n");
  // Always rendered, even when empty: Settings swaps its contents when a theme is picked.
  return <style id={PALETTE_STYLE_ID} dangerouslySetInnerHTML={{ __html: css }} />;
}
