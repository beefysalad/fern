import { diffDays, utcToZoned } from "@/lib/fern/dates";
import type { CalEvent } from "@/lib/fern/types";
import type { ServerEvent } from "./events";

/**
 * Converts saved events into the shape the calendar uses: `day` is whole days from today in the
 * user's zone, `start` is minutes after local midnight, `dur` is minutes. An event that runs past
 * midnight is shown on the day it starts, cut off at the end of that day.
 */
export function toClientEvents(events: ServerEvent[], today: string, timeZone: string): CalEvent[] {
  return events.map((e) => {
    const s = utcToZoned(new Date(e.startsAt), timeZone);
    const minutes = Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000);
    return {
      id: e.id,
      title: e.title,
      start: s.minutes,
      dur: Math.max(1, Math.min(minutes, 1440 - s.minutes)),
      day: diffDays(s.ymd, today),
      kind: e.kind.toLowerCase() as CalEvent["kind"],
    };
  });
}
