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
