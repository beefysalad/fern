// The colors of projects and epics, to pick one from.
import { PROJECT_COLORS } from "@/lib/fern/tickets";
import "./hues.css";

/** In the order of PROJECT_COLORS. */
const COLOR_NAMES = ["Purple", "Blue", "Teal", "Orange", "Pink", "Gold"];

export function Hues({ value, onPick, name }: { value: string | null; onPick: (color: string) => void; name?: string }) {
  return (
    <div className="pj-hues">
      {PROJECT_COLORS.map((c, i) => (
        <button key={c} type="button" name={name} className="pj-hue" style={{ background: c }} aria-label={COLOR_NAMES[i]} title={COLOR_NAMES[i]} aria-pressed={c === value} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}
