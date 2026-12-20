import { addDays, diffDays, toDbDate } from "./dates";
import type { ListName } from "./types";
import { fmt } from "./utils";

/** What a line typed in Quick add means. Anything that was not understood stays in the title. */
export interface QuickAdd {
  title: string;
  /** YYYY-MM-DD. Always set when there is a time. */
  date: string | null;
  /** Minutes after midnight. */
  time: number | null;
  /** Minutes, only when a length or an end was typed. */
  dur: number | null;
  /** Only when a list was typed, such as #work. */
  list: ListName | null;
}

/** The day and minute it is for the person, in their own time zone. */
export type QuickNow = { ymd: string; minutes: number };

export const DEFAULT_EVENT_MINUTES = 60;

const DAY = 1440;
const HALF = DAY / 2;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY = "(sunday|monday|mon|tuesday|tues|tue|wednesday|thursday|thurs|thur|thu|friday|fri|saturday)";
const SHORT_WEEKDAY = "(sun|wed|sat)"; // also words on their own ("sun cream"), so they need more to go on
const MONTH = "(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)";
const END = "(?=\\s|[,;!?]|\\.\\s)";
const JOIN = "(?:(?:on|by|due|this) )";
const AT = "(?:at |from |@)?";
const CLOCK = "(\\d{1,2})(?::([0-5]\\d))?";
const DASH = "\\s*[-–]\\s*";

const re = (source: string) => new RegExp("\\s" + source + END, "i");
const RE = {
  list: re("#(work|personal|health|home)"),
  range: re(`${AT}${CLOCK}\\s*(am|pm)?(?:${DASH}|\\s+to\\s+)${CLOCK}\\s*(am|pm)`),
  rangeStart: re(`${AT}${CLOCK}\\s*(am|pm)${DASH}${CLOCK}`),
  // "2pm to 3" only at the end or before a day: "6pm to 5 people" is not a range.
  rangeStartTo: new RegExp(`\\s${AT}${CLOCK}\\s*(am|pm)\\s+to\\s+${CLOCK}(?=\\s*$|\\s(?:${JOIN}|next )?(?:today|tonight|tomorrow|tmrw|${WEEKDAY}|${SHORT_WEEKDAY}|${MONTH})${END})`, "i"),
  range24: re(`${AT}(\\d{1,2}):([0-5]\\d)(?:${DASH}|\\s+to\\s+)(\\d{1,2}):([0-5]\\d)`),
  time: re(`${AT}${CLOCK}\\s*(am|pm)`),
  time24: re(`${AT}(\\d{1,2}):([0-5]\\d)`),
  noon: re("(?:at )?noon"),
  length: re("for (\\d{1,4})\\s*(minutes?|mins?|m|hours?|hrs?|h)"),
  today: re(`${JOIN}?(?:today|tonight)`),
  tomorrow: re(`${JOIN}?(?:tomorrow|tmrw)`),
  inDays: re("in (\\d{1,3}) (day|week)s?"),
  nextWeekday: re(`(?:on |by |due )?next (?:${WEEKDAY}|${SHORT_WEEKDAY})`),
  weekday: re(`${JOIN}?${WEEKDAY}`),
  joinedShort: re(`${JOIN}${SHORT_WEEKDAY}`),
  lastShort: new RegExp(`\\s${SHORT_WEEKDAY}\\s*$`, "i"),
  iso: re(`${JOIN}?(\\d{4})-(\\d\\d)-(\\d\\d)`),
  monthDay: re(`${JOIN}?${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`),
  dayMonth: re(`${JOIN}?(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}(?:,? (\\d{4}))?`),
};

/** Minutes after midnight for a 12-hour clock, or null when there is no such time. */
function clock12(h: string, m: string | undefined, half: string): number | null {
  const hour = Number(h);
  if (hour < 1 || hour > 12) return null;
  return ((hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(m ?? 0);
}

/** The same for a time with no am or pm. "4:30" means the afternoon; "04:30" is how you would write the morning. */
function clock24(h: string, m: string): number | null {
  const hour = Number(h);
  if (hour > 23) return null;
  return (h.length === 1 && hour >= 1 && hour <= 6 ? hour + 12 : hour) * 60 + Number(m);
}

/** The end of a range typed with no am or pm: the next time the clock shows it after `start`, unless it is written in 24 hours. */
function endAfter(start: number | null, h: string, m: string | undefined): number | null {
  const hour = Number(h);
  if (start === null || hour > 23) return null;
  const end = hour * 60 + Number(m ?? 0);
  if (hour > 12 || h.startsWith("0")) return end;
  return (start + (((end - start) % HALF) + HALF) % HALF) % DAY;
}

/** A real calendar day, or null (February 30). */
function dayOf(y: number, month: number, d: number): string | null {
  const ymd = `${String(y).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  try {
    toDbDate(ymd);
    return ymd;
  } catch {
    return null;
  }
}

/**
 * Reads one line typed in Quick add: "dentist fri 2-3pm" is an hour on Friday called Dentist. Plain rules, no network.
 * It only takes what it is sure of; "6 eggs" and "12/5" stay in the title.
 */
export function parseQuickAdd(text: string, now: QuickNow): QuickAdd {
  let rest = ` ${text.replace(/\s+/g, " ").trim()} `;
  let date: string | null = null;
  let time: number | null = null;
  let dur: number | null = null;
  let list: ListName | null = null;

  let badDate = false; // a date was typed, but there is no such day: February 30

  /** Cuts the match out of the text, unless `accept` finds it makes no sense and returns false. */
  const take = (pattern: RegExp, accept: (m: RegExpExecArray) => boolean): boolean => {
    const m = pattern.exec(rest);
    if (!m || !accept(m)) return false;
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return true;
  };
  const setTime = (start: number | null, end?: number | null) => {
    if (start === null || end === null || start === end) return false;
    time = start;
    if (end !== undefined) dur = (end - start + DAY) % DAY;
    return true;
  };
  const setDate = (ymd: string | null) => {
    date = ymd;
    if (ymd === null) badDate = true;
    return ymd !== null;
  };

  take(RE.list, (m) => {
    list = (m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) as ListName;
    return true;
  });

  const whole = rest;

  /** A range that makes no sense (3pm to 3pm, 2pm to 25) must not be read as just its first half. */
  let badRange = false;
  const range = (pattern: RegExp, read: (m: RegExpExecArray) => boolean) =>
    !badRange &&
    take(pattern, (m) => {
      badRange = !read(m);
      return !badRange;
    });
  const timed =
    range(RE.range, (m) => {
      const end = clock12(m[4], m[5], m[6]);
      let start = clock12(m[1], m[2], m[3] ?? m[6]);
      // "11-1pm" starts in the morning: without its own am or pm, the start is the half-day that comes before the end.
      if (start !== null && end !== null && !m[3] && start > end) start = (start + HALF) % DAY;
      return setTime(start, end);
    }) ||
    range(RE.rangeStart, (m) => {
      const start = clock12(m[1], m[2], m[3]);
      return setTime(start, endAfter(start, m[4], m[5]));
    }) ||
    range(RE.rangeStartTo, (m) => {
      const start = clock12(m[1], m[2], m[3]);
      return setTime(start, endAfter(start, m[4], m[5]));
    }) ||
    range(RE.range24, (m) => {
      const start = clock24(m[1], m[2]);
      const in24 = Number(m[1]) > 12 || m[1].startsWith("0"); // "14:00-10:00" ends in the morning
      return setTime(start, in24 && m[3].length === 2 ? clock24(m[3], m[4]) : endAfter(start, m[3], m[4]));
    }) ||
    (!badRange &&
      (take(RE.time, (m) => setTime(clock12(m[1], m[2], m[3]))) ||
        take(RE.time24, (m) => setTime(clock24(m[1], m[2]))) ||
        take(RE.noon, () => setTime(HALF))));
  if (timed && dur === null) {
    take(RE.length, (m) => {
      const minutes = Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
      if (minutes < 1 || minutes >= DAY) return false;
      dur = minutes;
      return true;
    });
  }

  const today = toDbDate(now.ymd).getUTCDay();
  const weekdayOf = (name: string) => WEEKDAYS.indexOf(name.slice(0, 3).toLowerCase());
  const coming = (m: RegExpExecArray) => setDate(addDays(now.ymd, (weekdayOf(m[1]) - today + 7) % 7 || 7));
  /** With no year typed, the next time that day comes round. */
  const monthDay = (name: string, d: string, y: string | undefined) => {
    const month = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
    if (y) return setDate(dayOf(Number(y), month, Number(d)));
    const year = Number(now.ymd.slice(0, 4));
    const soon = dayOf(year, month, Number(d));
    return setDate(soon !== null && soon < now.ymd ? dayOf(year + 1, month, Number(d)) : soon);
  };
  void (
    take(RE.today, () => setDate(now.ymd)) ||
    take(RE.tomorrow, () => setDate(addDays(now.ymd, 1))) ||
    take(RE.inDays, (m) => setDate(addDays(now.ymd, Number(m[1]) * (m[2].toLowerCase() === "week" ? 7 : 1)))) ||
    // Weeks start on Monday, so "next fri" is the Friday of the week after this one.
    take(RE.nextWeekday, (m) => setDate(addDays(now.ymd, 7 - ((today + 6) % 7) + ((weekdayOf(m[1] ?? m[2]) + 6) % 7)))) ||
    take(RE.weekday, coming) ||
    take(RE.joinedShort, coming) ||
    take(RE.lastShort, coming) ||
    take(RE.iso, (m) => setDate(dayOf(Number(m[1]), Number(m[2]), Number(m[3])))) ||
    take(RE.monthDay, (m) => monthDay(m[1], m[2], m[3])) ||
    take(RE.dayMonth, (m) => monthDay(m[2], m[1], m[3]))
  );
  if (badRange || (badDate && date === null)) {
    // Never schedule it for some other day or time than was typed: keep the words and leave it open.
    rest = whole;
    date = time = dur = null;
  }
  if (time !== null && date === null) date = addDays(now.ymd, time <= now.minutes ? 1 : 0);

  let title = rest.replace(/\s+/g, " ").replace(/ ([,;!?.])/g, "$1").replace(/^[\s,;]+|[\s,;]+$/g, "");
  if (!title) title = text.replace(/\s+/g, " ").trim(); // nothing but a date and time: better than no name
  // "call mom" becomes "Call mom", but "iPhone repair" keeps its own capitals.
  if (/^\p{Ll}+(?:[\s,.!?'’]|$)/u.test(title)) title = title[0].toUpperCase() + title.slice(1);
  return { title, date, time, dur, list };
}

/** "Today", "Tomorrow, Mon, Dec 21", "Fri, Dec 25", with the year when it is not this one. */
export function quickDay(ymd: string, today: string): string {
  const away = diffDays(ymd, today);
  if (away === 0) return "Today";
  const sameYear = ymd.slice(0, 4) === today.slice(0, 4);
  const day = toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
  return away === 1 ? `Tomorrow, ${day}` : day;
}

export const quickTimes = (start: number, dur: number): string => `${fmt(start)} to ${fmt((start + dur) % DAY)}${start + dur > DAY ? " next day" : ""}`;
