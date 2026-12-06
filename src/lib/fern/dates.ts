/**
 * Calendar-day helpers. Rules:
 * - A "day" is a YYYY-MM-DD string. Date-only columns (@db.Date) are read and written as UTC midnight.
 * - "Today" and day boundaries always come from the person's IANA time zone, never the server's.
 */

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const match = YMD.exec(ymd);
  if (!match) throw new Error(`Invalid date: ${ymd}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new Error(`Invalid date: ${ymd}`);
  }
  return { y, m, d };
}

function formatYmd(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** UTC midnight for a YYYY-MM-DD string. Throws on malformed or impossible dates. */
export function toDbDate(ymd: string): Date {
  const { y, m, d } = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Reads the UTC parts of a date-only column value. */
export function fromDbDate(date: Date): string {
  return formatYmd(date);
}

/** The calendar day it is right now in `tz` (an IANA zone such as "Asia/Manila"). */
export function todayIn(tz: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(ymd: string, n: number): string {
  const date = toDbDate(ymd);
  date.setUTCDate(date.getUTCDate() + n);
  return formatYmd(date);
}

/** Whole calendar days from `from` to `ymd` (negative when `ymd` is earlier). */
export function diffDays(ymd: string, from: string): number {
  return Math.round((toDbDate(ymd).getTime() - toDbDate(from).getTime()) / 86_400_000);
}

/** First day of the month containing `ymd` (start) and first day of the next month (end, exclusive). */
export function monthRange(ymd: string): { start: string; end: string } {
  const { y, m } = parseYmd(ymd);
  return { start: formatYmd(new Date(Date.UTC(y, m - 1, 1))), end: formatYmd(new Date(Date.UTC(y, m, 1))) };
}

/** Offset of `tz` from UTC at the instant `at`, in milliseconds (local minus UTC). */
function offsetMs(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

function localMidnightUtc(ymd: string, tz: string): Date {
  const guess = toDbDate(ymd).getTime();
  let result = guess - offsetMs(new Date(guess), tz);
  const corrected = guess - offsetMs(new Date(result), tz);
  if (corrected !== result) result = corrected;
  return new Date(result);
}

/** The UTC instants where the calendar day `ymd` starts and ends in `tz` (end is exclusive). */
export function dayRangeUtc(ymd: string, tz: string): { start: Date; end: Date } {
  return { start: localMidnightUtc(ymd, tz), end: localMidnightUtc(addDays(ymd, 1), tz) };
}

/** The instant at which the wall clock in `tz` reads `minutes` after midnight on `ymd`. */
export function zonedTimeToUtc(ymd: string, minutes: number, tz: string): Date {
  const guess = toDbDate(ymd).getTime() + minutes * 60_000;
  let result = guess - offsetMs(new Date(guess), tz);
  const corrected = guess - offsetMs(new Date(result), tz);
  if (corrected !== result) result = corrected;
  return new Date(result);
}

/** The local calendar day and minutes after local midnight for an instant, in `tz`. */
export function utcToZoned(at: Date, tz: string): { ymd: string; minutes: number } {
  const local = new Date(at.getTime() + offsetMs(at, tz));
  return { ymd: formatYmd(local), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}
