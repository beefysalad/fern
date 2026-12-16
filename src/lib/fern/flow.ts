import type { FlowSessionView } from "@/server/flow";
import { addDays, diffDays, utcToZoned } from "./dates";
import { mondayOf } from "./habit-rules";
import { fmtDuration } from "./sleep";

/** The three session lengths (focus and break, minutes). */
export const FLOW_PRESETS: readonly { focus: number; break: number }[] = [
  { focus: 25, break: 5 },
  { focus: 50, break: 10 },
  { focus: 15, break: 3 },
];

export type FlowPreset = { focus: number; break: number };

/** The most saved presets a person can keep, and the length limits for a session (the server enforces the same). */
export const FLOW_PRESET_LIMITS = { max: 6, focusMin: 1, focusMax: 180, breakMin: 0, breakMax: 60 } as const;

const isMinutes = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** A focus and break length a session can have. */
export function isFlowPreset(v: unknown): v is FlowPreset {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return isMinutes(p.focus, FLOW_PRESET_LIMITS.focusMin, FLOW_PRESET_LIMITS.focusMax) && isMinutes(p.break, FLOW_PRESET_LIMITS.breakMin, FLOW_PRESET_LIMITS.breakMax);
}

export const samePreset = (a: FlowPreset, b: FlowPreset) => a.focus === b.focus && a.break === b.break;

/** A stored list of presets, made safe: valid entries only, none repeating a built-in or an earlier one, at most the limit. */
export function cleanPresets(stored: unknown): FlowPreset[] {
  if (!Array.isArray(stored)) return [];
  const out: FlowPreset[] = [];
  for (const raw of stored) {
    if (!isFlowPreset(raw)) continue;
    const p = { focus: raw.focus, break: raw.break };
    if (FLOW_PRESETS.some((b) => samePreset(b, p)) || out.some((o) => samePreset(o, p))) continue;
    out.push(p);
    if (out.length === FLOW_PRESET_LIMITS.max) break;
  }
  return out;
}

/** What the chips show: the three built-ins, then the person's own. */
export const allPresets = (custom: readonly FlowPreset[]): FlowPreset[] => [...FLOW_PRESETS, ...custom];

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

/** How long after a session ends Fern still asks whether its task is finished. */
export const ASK_DONE_WINDOW_MS = 30 * MIN;

/**
 * Whether to ask "Did you finish it?" about the session that just ended: it was on a task, it ended less than 30 minutes
 * ago, the task still exists and is not done, and the person has not already answered.
 */
export function askDoneAbout(
  last: { id: string; taskId: string | null; endedAt: string | null } | null,
  task: { id: string; done: boolean } | null,
  answered: boolean,
  now: number,
): boolean {
  if (!last?.taskId || !last.endedAt || !task || task.id !== last.taskId || task.done || answered) return false;
  return now - Date.parse(last.endedAt) < ASK_DONE_WINDOW_MS;
}

/** "3 sessions · 1h 15m" for a task's meta line; null before its first session. */
export function focusTally(sessions: number, minutes: number): string | null {
  return sessions < 1 ? null : `${sessions} ${sessions === 1 ? "session" : "sessions"} · ${fmtDuration(minutes)}`;
}

const ANSWERED_KEEP = 20;
const answeredList = (stored: string | null): string[] => {
  try {
    const v: unknown = JSON.parse(stored || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Whether a "Did you finish it?" prompt for this session was already answered, from the stored text. Anything unreadable counts as no. */
export const wasAnswered = (stored: string | null, sessionId: string): boolean => answeredList(stored).includes(sessionId);

/** Answers from storage and from memory together, as stored text. Lets an answer survive a storage write that was refused. */
export function mergeAnswered(stored: string | null, memory: string | null): string {
  return JSON.stringify([...new Set([...answeredList(stored), ...answeredList(memory)])].slice(-ANSWERED_KEEP));
}

/** The stored text with this session added, keeping only the last 20. */
export function addAnswered(stored: string | null, sessionId: string): string {
  const list = answeredList(stored).filter((id) => id !== sessionId);
  return JSON.stringify([...list, sessionId].slice(-ANSWERED_KEEP));
}

/** The finished session "Start next" offers: only while idle and within 3 hours of its end. */
export function startNextFor(last: FlowSessionView | null, idle: boolean, now: number): FlowSessionView | null {
  if (!idle || !last || !last.endedAt) return null;
  return now - Date.parse(last.endedAt) < 3 * 3_600_000 ? last : null;
}
