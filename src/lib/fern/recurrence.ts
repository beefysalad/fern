import { addDays, diffDays, toDbDate, utcToZoned, zonedTimeToUtc } from "./dates";

export const REPEATS = ["NONE", "DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"] as const;
export type Repeat = (typeof REPEATS)[number];

/** `timeZone`, when set, is the zone the series was made in (an imported one); otherwise it follows the caller's `tz`. */
export type Series = { startsAt: string; endsAt: string; repeat: Repeat; repeatUntil: string | null; timeZone?: string | null };
export type Occurrence = { startsAt: string; endsAt: string };

const MAX_OCCURRENCES = 2000;
const dayOfMonth = (ymd: string) => Number(ymd.slice(8, 10));
const weekday = (ymd: string) => toDbDate(ymd).getUTCDay();

function matches(repeat: Repeat, ymd: string, anchorYmd: string): boolean {
  switch (repeat) {
    case "DAILY":
      return true;
    case "WEEKDAYS":
      return ymd === anchorYmd || (weekday(ymd) >= 1 && weekday(ymd) <= 5);
    case "WEEKLY":
      return diffDays(ymd, anchorYmd) % 7 === 0;
    case "MONTHLY":
      return dayOfMonth(ymd) === dayOfMonth(anchorYmd);
    default:
      return false;
  }
}

/**
 * The occurrences of an event series that overlap [range.from, range.to), in start order.
 * The stored start is the series anchor. Each later occurrence keeps the anchor's wall-clock time in the series'
 * own zone (`series.timeZone`, else `tz`), so a 9:00 New York meeting stays at 9:00 New York time across that
 * zone's daylight-saving changes, wherever the viewer is, and has the same length.
 * `repeatUntil` is a calendar day in that same zone, inclusive.
 */
export function expandOccurrences(series: Series, range: { from: Date; to: Date }, viewerTz: string): Occurrence[] {
  const tz = series.timeZone || viewerTz;
  const start = new Date(series.startsAt);
  const end = new Date(series.endsAt);
  const durMs = end.getTime() - start.getTime();
  const overlaps = (s: number, e: number) => s < range.to.getTime() && e > range.from.getTime();

  if (series.repeat === "NONE") return overlaps(start.getTime(), end.getTime()) ? [{ startsAt: series.startsAt, endsAt: series.endsAt }] : [];

  const anchor = utcToZoned(start, tz);
  const firstDay = utcToZoned(new Date(range.from.getTime() - durMs), tz).ymd;
  const lastDay = utcToZoned(range.to, tz).ymd;
  const out: Occurrence[] = [];

  for (let ymd = firstDay > anchor.ymd ? firstDay : anchor.ymd; ymd <= lastDay && out.length < MAX_OCCURRENCES; ymd = addDays(ymd, 1)) {
    if (series.repeatUntil && ymd > series.repeatUntil) break;
    if (!matches(series.repeat, ymd, anchor.ymd)) continue;
    const s = ymd === anchor.ymd ? start : zonedTimeToUtc(ymd, anchor.minutes, tz);
    const e = new Date(s.getTime() + durMs);
    if (overlaps(s.getTime(), e.getTime())) out.push({ startsAt: s.toISOString(), endsAt: e.toISOString() });
  }
  return out;
}
