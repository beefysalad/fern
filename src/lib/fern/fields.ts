import { fmt } from "./utils";

/** Times of day every `step` minutes, labelled "1:30 PM"; `current` is kept (in order) when it is off that grid. */
export function timeOptions(step: number, current?: number | null): { value: number; label: string }[] {
  const values = Array.from({ length: Math.ceil(1440 / step) }, (_, i) => i * step);
  if (current != null && current >= 0 && current < 1440 && !values.includes(current)) {
    values.push(current);
    values.sort((a, b) => a - b);
  }
  return values.map((value) => ({ value, label: fmt(value) }));
}

/**
 * Minutes after midnight for what someone typed into a time field: "1:30 pm", "130p", "13:45", "9". Without am or pm,
 * an hour of 1 to 12 keeps the `fallback` time's half of the day, and 13 to 23 is read as 24-hour time. Null if it is not a time.
 */
export function parseTime(text: string, fallback = 540): number | null {
  const m = /^\s*(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?m?\.?\s*$/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59 || h > 23) return null;
  const mer = m[3]?.toLowerCase();
  if (mer) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (mer === "p" ? 12 : 0);
  } else if (h >= 1 && h <= 12) {
    h = (h % 12) + (fallback >= 720 ? 12 : 0);
  }
  return h * 60 + min;
}

/** A calendar Date (local midnight) for YYYY-MM-DD, and back: the date picker works in the browser's local days. */
export function fromYmdLocal(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function toYmdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** True when a key event comes from inside an open dropdown or popover: Escape there closes the popup, not the dialog. */
export function inPopup(e: Event): boolean {
  const t = e.target as { closest?: (sel: string) => unknown } | null;
  return !!t?.closest?.('[data-slot="select-content"], [data-slot="popover-content"]');
}
