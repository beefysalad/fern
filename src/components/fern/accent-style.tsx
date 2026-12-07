import { accentCss, type AccentKey } from "@/lib/fern/onboarding";

/** Re-tints the signed-in dashboard only. Public pages never render this, so they stay violet. */
export function AccentStyle({ accent }: { accent: AccentKey }) {
  const css = accentCss(accent);
  if (!css) return null;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
