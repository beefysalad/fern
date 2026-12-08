import { parseEventUrl } from "@/lib/fern/event-link";
import { toDbDate, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import type { Repeat } from "@/lib/fern/recurrence";
import type { ExternalEvent, PushEvent } from "./types";

/** The parts of a Google Calendar event resource that Fern reads or writes. */
export type GoogleEvent = {
  id: string;
  etag?: string;
  updated?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  recurringEventId?: string;
  recurrence?: string[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
};

export type GoogleChange = { type: "upsert"; event: ExternalEvent } | { type: "delete"; id: string } | { type: "skip" };

const MAX_TITLE = 200;
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR"];
const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const safeUrl = (raw: string | undefined): string | null => {
  if (!raw) return null;
  try {
    return parseEventUrl(raw);
  } catch {
    return null;
  }
};
const firstUrlIn = (text: string | undefined): string | null => {
  const m = text?.match(/https?:\/\/[^\s<>"')]+/i);
  return m ? safeUrl(m[0]) : null;
};

function meetingLink(g: GoogleEvent): string | null {
  const video = g.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri;
  return safeUrl(g.hangoutLink) ?? safeUrl(video) ?? firstUrlIn(g.location) ?? firstUrlIn(g.description);
}

/** Reads UNTIL (a date or a UTC date-time) as a calendar day in `tz`. */
function untilDay(value: string, tz: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(value);
  if (!m) return null;
  if (!m[4]) return `${m[1]}-${m[2]}-${m[3]}`;
  return utcToZoned(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])), tz).ymd;
}

/** An IANA zone name the runtime knows, or null. */
function validZone(tz: string | undefined): string | null {
  if (!tz || !/^[A-Za-z][A-Za-z_]*(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

type Mapped = { repeat: Repeat; repeatUntil: string | null; readOnly: boolean };
const UNSUPPORTED: Mapped = { repeat: "NONE", repeatUntil: null, readOnly: true };

/** Maps a recurrence to one of Fern's options only when it means exactly the same thing. */
function mapRecurrence(recurrence: string[] | undefined, startYmd: string, tz: string): Mapped {
  if (!recurrence?.length) return { repeat: "NONE", repeatUntil: null, readOnly: false };
  if (recurrence.length !== 1 || !recurrence[0].toUpperCase().startsWith("RRULE:")) return UNSUPPORTED;
  const parts = new Map(recurrence[0].slice(6).split(";").map((p) => p.split("=") as [string, string]));
  const allowed = new Set(["FREQ", "UNTIL", "BYDAY", "BYMONTHDAY", "INTERVAL", "WKST"]);
  if ([...parts.keys()].some((k) => !allowed.has(k))) return UNSUPPORTED; // COUNT, BYSETPOS, ...
  if (parts.has("INTERVAL") && parts.get("INTERVAL") !== "1") return UNSUPPORTED;

  const freq = parts.get("FREQ");
  const byDay = parts.get("BYDAY")?.split(",").sort().join(",");
  const startDay = DAY_CODES[toDbDate(startYmd).getUTCDay()];
  const startDom = String(Number(startYmd.slice(8, 10)));
  let repeat: Repeat | null = null;
  if (freq === "DAILY" && !byDay && !parts.has("BYMONTHDAY")) repeat = "DAILY";
  else if (freq === "WEEKLY" && !parts.has("BYMONTHDAY")) {
    if (!byDay || byDay === startDay) repeat = "WEEKLY";
    else if (byDay === [...WEEKDAYS].sort().join(",")) repeat = "WEEKDAYS";
  } else if (freq === "MONTHLY" && !byDay && (!parts.has("BYMONTHDAY") || parts.get("BYMONTHDAY") === startDom)) repeat = "MONTHLY";
  if (!repeat) return UNSUPPORTED;

  const until = parts.get("UNTIL");
  let repeatUntil: string | null = null;
  if (until) {
    repeatUntil = untilDay(until, tz);
    if (!repeatUntil) return UNSUPPORTED;
  }
  return { repeat, repeatUntil, readOnly: false };
}

/**
 * Converts a Google event into Fern's terms. All-day events, and changed single occurrences of a series,
 * are skipped; a cancelled event is reported as a deletion so the Fern copy goes away.
 */
export function fromGoogleEvent(g: GoogleEvent, timeZone: string): GoogleChange {
  if (g.recurringEventId) return { type: "skip" };
  if (g.status === "cancelled") return { type: "delete", id: g.id };
  const start = g.start?.dateTime;
  const end = g.end?.dateTime;
  if (!start || !end) return { type: "skip" };
  const startsAt = new Date(start);
  const endsAt = new Date(end);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) return { type: "skip" };

  // A series repeats in the zone it was made in (Google's start.timeZone), not the viewer's: its weekdays, its UNTIL
  // day and its daylight-saving shifts all follow that zone.
  const seriesZone = g.recurrence?.length ? validZone(g.start?.timeZone) : null;
  const zone = seriesZone ?? timeZone;
  const rule = mapRecurrence(g.recurrence, utcToZoned(startsAt, zone).ymd, zone);
  return {
    type: "upsert",
    event: {
      externalId: g.id,
      etag: g.etag ?? "",
      updatedAt: g.updated ? new Date(g.updated).toISOString() : new Date(0).toISOString(),
      title: g.summary?.trim().slice(0, MAX_TITLE) || "(No title)",
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      url: meetingLink(g),
      ...rule,
      timeZone: rule.repeat === "NONE" ? null : seriesZone,
    },
  };
}

const wall = (iso: string, tz: string) => {
  const z = utcToZoned(new Date(iso), tz);
  const hh = String(Math.floor(z.minutes / 60)).padStart(2, "0");
  const mm = String(z.minutes % 60).padStart(2, "0");
  return `${z.ymd}T${hh}:${mm}:00`;
};

function rrule(e: PushEvent, tz: string): string[] {
  if (e.repeat === "NONE") return [];
  const base = { DAILY: "FREQ=DAILY", WEEKLY: "FREQ=WEEKLY", WEEKDAYS: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", MONTHLY: "FREQ=MONTHLY" }[e.repeat];
  if (!e.repeatUntil) return ["RRULE:" + base];
  const end = zonedTimeToUtc(e.repeatUntil, 23 * 60 + 59, tz); // the last minute of that day, so the day is included
  const stamp = end.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  return [`RRULE:${base};UNTIL=${stamp}`];
}

/** What Fern writes to Google. */
export type GoogleWrite = {
  summary: string;
  start: { dateTime: string; timeZone?: string };
  end: { dateTime: string; timeZone?: string };
  recurrence?: string[];
  location?: string;
};

/**
 * The body to send to Google. Times are written as local wall-clock time plus the zone name,
 * so a repeating event keeps its time across daylight-saving changes.
 * For an event that came from Google (`patchOfImported`), only the title and the start and end instants are sent:
 * its location, repeat rule and time zone belong to Google and are left exactly as they are.
 */
export function toGoogleEvent(e: PushEvent, timeZone: string, opts: { patchOfImported?: boolean } = {}): GoogleWrite {
  if (opts.patchOfImported) return { summary: e.title, start: { dateTime: e.startsAt }, end: { dateTime: e.endsAt } };
  return {
    summary: e.title,
    start: { dateTime: wall(e.startsAt, timeZone), timeZone },
    end: { dateTime: wall(e.endsAt, timeZone), timeZone },
    recurrence: rrule(e, timeZone),
    ...(e.url ? { location: e.url } : {}),
  };
}
