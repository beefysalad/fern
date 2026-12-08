import { addDays, diffDays, utcToZoned } from "./dates";
import { mondayOf } from "./habit-rules";

/** The three session lengths (focus and break, minutes). */
export const FLOW_PRESETS: readonly { focus: number; break: number }[] = [
  { focus: 25, break: 5 },
  { focus: 50, break: 10 },
  { focus: 15, break: 3 },
];

export type FlowTimes = { startedAt: Date; pausedAt: Date | null; pausedMs: number; focusMinutes: number; breakMinutes: number };
export type FlowEnd = { endedAt: Date; minutes: number; breakEndsAt: Date };

const MIN = 60_000;

/** Time spent in flow so far: frozen while paused, never negative. */
export function elapsedMs(s: FlowTimes, now: Date): number {
  return Math.max(0, (s.pausedAt ?? now).getTime() - s.startedAt.getTime() - s.pausedMs);
}

export function remainingMs(s: FlowTimes, now: Date): number {
  return Math.max(0, s.focusMinutes * MIN - elapsedMs(s, now));
}

/** The end of a running session whose time is up, dated when it really ended; null while paused or still going. */
export function completeIfDue(s: FlowTimes, now: Date): FlowEnd | null {
  if (s.pausedAt || remainingMs(s, now) > 0) return null;
  const endedAt = new Date(s.startedAt.getTime() + s.pausedMs + s.focusMinutes * MIN);
  return { endedAt, minutes: s.focusMinutes, breakEndsAt: new Date(endedAt.getTime() + s.breakMinutes * MIN) };
}

/** Finishing before the time is up: whole minutes spent, with the break from now. Null (nothing to keep) under a minute. */
export function finishEarly(s: FlowTimes, now: Date): FlowEnd | null {
  const minutes = Math.min(s.focusMinutes, Math.floor(elapsedMs(s, now) / MIN));
  if (minutes < 1) return null;
  const endedAt = s.pausedAt ?? now;
  return { endedAt, minutes, breakEndsAt: new Date(now.getTime() + s.breakMinutes * MIN) };
}

/** "25:00", "4:05": the countdown, rounded up to the second. */
export function clockLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export type FlowDone = { startedAt: Date; minutes: number; listId: string | null };
export type FlowWeek = {
  days: { ymd: string; minutes: number }[];
  total: number;
  sessions: number;
  streak: number;
  byList: { listId: string | null; minutes: number }[];
};

/** This week (Monday to Sunday) in the person's zone, and the run of days with a session up to today. */
export function weekStats(done: FlowDone[], today: string, tz: string): FlowWeek {
  const monday = mondayOf(today);
  const byDay = new Map<string, number>();
  const lists = new Map<string | null, number>();
  let total = 0, sessions = 0;
  for (const d of done) {
    const ymd = utcToZoned(d.startedAt, tz).ymd;
    byDay.set(ymd, (byDay.get(ymd) ?? 0) + d.minutes);
    const offset = diffDays(ymd, monday);
    if (offset < 0 || offset > 6) continue;
    total += d.minutes;
    sessions++;
    lists.set(d.listId, (lists.get(d.listId) ?? 0) + d.minutes);
  }
  let streak = 0;
  for (let day = byDay.has(today) ? today : addDays(today, -1); byDay.has(day); day = addDays(day, -1)) streak++;
  return {
    days: Array.from({ length: 7 }, (_, i) => { const ymd = addDays(monday, i); return { ymd, minutes: byDay.get(ymd) ?? 0 }; }),
    total,
    sessions,
    streak,
    byList: [...lists].map(([listId, minutes]) => ({ listId, minutes })).sort((a, b) => b.minutes - a.minutes),
  };
}
