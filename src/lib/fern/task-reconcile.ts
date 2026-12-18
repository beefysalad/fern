import { addDays, zonedTimeToUtc } from "./dates";
import type { Task } from "./types";

/** The day an event dialog is measured from: the day it was opened on, else the current one. An empty string counts as missing. */
export const baseDayOf = (draftBase: string | undefined, current: string): string => draftBase || current;

/** The saved start and end instants for an event on `day` (days from `baseToday`), starting `start` minutes in. */
export function eventWindowFor(baseToday: string, day: number, start: number, dur: number, timeZone: string): { startsAt: string; endsAt: string } {
  const ymd = addDays(baseToday, day);
  return { startsAt: zonedTimeToUtc(ymd, start, timeZone).toISOString(), endsAt: zonedTimeToUtc(ymd, start + dur, timeZone).toISOString() };
}

/**
 * The length to save for an edited event. An overnight event is shown cut off at midnight; unless the person picked a
 * new length, its real length is kept, so editing only the title does not shorten it.
 */
export function savedDuration(draft: { dur: number; fullDur?: number }, chosen: number): number {
  return draft.fullDur !== undefined && chosen === draft.dur ? draft.fullDur : chosen;
}

/** Puts `task` back at `index` (or the end if that is past it). Leaves the list alone if it is already there. */
export function reinsertAt(tasks: Task[], task: Task, index: number): Task[] {
  if (tasks.some((x) => x.id === task.id)) return tasks;
  const at = Math.max(0, Math.min(index, tasks.length));
  return [...tasks.slice(0, at), task, ...tasks.slice(at)];
}
