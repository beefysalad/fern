import { brandMark } from "@/lib/fern/brands";

/** A rounded tile with the brand's logo, or a coloured initial for names Fern does not recognise. */
export function BrandMark({ name, size = 36 }: { name: string; size?: number }) {
  const mark = brandMark(name);
  return (
    <span
      className="brand-mark"
      aria-hidden="true"
      style={{ width: size, height: size, background: mark.bg, color: mark.ink, fontSize: size * (mark.label.length > 1 ? 0.34 : 0.42) }}
    >
      {mark.path ? (
        <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} fill="currentColor"><path d={mark.path} /></svg>
      ) : (
        mark.label
      )}
    </span>
  );
}
