import { addDays, dayRangeUtc, diffDays, utcToZoned } from "@/lib/fern/dates";
import { expandOccurrences } from "@/lib/fern/recurrence";
import type { CalEvent } from "@/lib/fern/types";
import type { ServerEvent } from "@/server/events";

export const WINDOW_DAYS_BACK = 180;
export const WINDOW_DAYS_AHEAD = 365;

/** The span of days the calendar loads: about six months back and a year ahead, in the user's own days. */
export function calendarWindow(today: string, timeZone: string): { from: Date; to: Date } {
  return { from: dayRangeUtc(addDays(today, -WINDOW_DAYS_BACK), timeZone).start, to: dayRangeUtc(addDays(today, WINDOW_DAYS_AHEAD), timeZone).end };
}

/**
 * Converts saved events into the shape the calendar uses: `day` is whole days from today in the
 * user's zone, `start` is minutes after local midnight, `dur` is minutes. An event that runs past
 * midnight is shown on the day it starts, cut off at the end of that day. A repeating series becomes
 * one entry per occurrence inside the calendar window; all share the series `id` and its `anchor`
 * (the day the series was first scheduled, in days from today).
 */
export function toClientEvents(events: ServerEvent[], today: string, timeZone: string): CalEvent[] {
  const window = calendarWindow(today, timeZone);
  return events.flatMap((e) => {
    const anchor = diffDays(utcToZoned(new Date(e.startsAt), timeZone).ymd, today);
    return expandOccurrences(e, window, timeZone).map((o) => {
      const s = utcToZoned(new Date(o.startsAt), timeZone);
      const minutes = Math.round((Date.parse(o.endsAt) - Date.parse(o.startsAt)) / 60_000);
      const dur = Math.max(1, Math.min(minutes, 1440 - s.minutes));
      const ev: CalEvent = {
        id: e.id,
        title: e.title,
        start: s.minutes,
        dur,
        day: diffDays(s.ymd, today),
        kind: e.kind.toLowerCase() as CalEvent["kind"],
        repeat: e.repeat.toLowerCase() as CalEvent["repeat"],
        anchor,
      };
      if (minutes > dur) ev.fullDur = minutes; // shown cut off at midnight; saves keep the real length
      if (e.url) ev.url = e.url;
      if (e.repeatUntil) ev.until = e.repeatUntil;
      if (e.readOnly) ev.readOnly = true;
      if (e.imported) ev.imported = true;
      if (e.source) ev.source = e.source.toLowerCase() as "google" | "outlook";
      return ev;
    });
  });
}
