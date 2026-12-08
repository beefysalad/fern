import type { HabitSummary } from "@/server/habits";
import { utcToZoned } from "./dates";
import { formatAmount, scheduleLabel, streakLabel } from "./habit-ui";
import { fmtDuration } from "./sleep";
import type { CalEvent, EventKind, Task } from "./types";

export const EVENT_COLOR: Record<EventKind, string> = { meeting: "#2383e2", focus: "#0f7b6c", personal: "#9065b0" };
const TASK_COLOR = "#d9730d";
const KIND_LABEL: Record<EventKind, string> = { meeting: "Meeting", focus: "Focus time", personal: "Personal" };

export type TimelineEntry = {
  key: string;
  kind: "event" | "task" | "habit" | "flow";
  id: string;
  minutes: number;
  title: string;
  sub: string;
  color: string;
  done: boolean;
  url?: string;
  /** For an amount habit that is not finished: how much the check button adds. */
  addStep?: number;
};

/** "45 min", "1 hour", "1.5 hours". */
export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const hours = Math.round((min / 60) * 10) / 10;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** "35 MIN", "1 H 20 MIN", "2 H". Upper case, for the caption on the Next up card. */
export function countdown(min: number): string {
  if (min <= 0) return "0 MIN";
  if (min < 60) return `${min} MIN`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} H ${m} MIN` : `${h} H`;
}

type HabitLike = Pick<HabitSummary, "id" | "name" | "color" | "timeMinutes" | "dueToday" | "doneToday" | "skippedToday" | "target" | "unit" | "step" | "amountToday" | "streak" | "streakUnit" | "schedule" | "weekdays" | "weeklyTarget">;

/** Finished Flow sessions as done timeline rows, at the local time each started. */
export function flowEntries(sessions: { id: string; startedAt: string; minutes: number | null; label: string | null }[], tz: string): TimelineEntry[] {
  return sessions.map((f) => ({
    key: `flow-${f.id}`, kind: "flow", id: f.id, minutes: utcToZoned(new Date(f.startedAt), tz).minutes, title: "Flow session",
    sub: fmtDuration(f.minutes ?? 0) + (f.label ? ` · ${f.label}` : ""), color: EVENT_COLOR.focus, done: true,
  }));
}

/** Today's events, timed tasks, timed habits and finished Flow sessions as one ordered list. Items with no time live in "Anytime today". */
export function buildTimeline(src: { events: CalEvent[]; tasks: Task[]; habits: HabitLike[]; now: number; flows?: TimelineEntry[] }): TimelineEntry[] {
  const events = src.events.filter((v) => v.day === 0).map((v): TimelineEntry => ({
    key: `e${v.id}:${v.start}`, kind: "event", id: v.id, minutes: v.start, title: v.title,
    sub: `${KIND_LABEL[v.kind]} · ${durationLabel(v.dur)}${v.url ? " · Meeting link" : ""}`,
    color: EVENT_COLOR[v.kind], done: v.start + v.dur <= src.now, url: v.url,
  }));
  const tasks = src.tasks.filter((t) => t.due === 0 && t.time != null).map((t): TimelineEntry => ({
    key: `t${t.id}`, kind: "task", id: t.id, minutes: t.time!, title: t.title, sub: `Task · ${t.list}`, color: TASK_COLOR, done: t.done,
  }));
  const habits = src.habits.filter((h) => h.dueToday && h.timeMinutes != null && !h.skippedToday).map((h): TimelineEntry => ({
    key: `h${h.id}`, kind: "habit", id: h.id, minutes: h.timeMinutes!, title: h.name, color: h.color, done: h.doneToday,
    sub: h.target != null ? `Habit · ${formatAmount(h.amountToday ?? 0, h.unit)} of ${formatAmount(h.target, h.unit)}` : `Habit · ${h.streak > 0 ? streakLabel(h) : scheduleLabel(h)}`,
    addStep: h.target != null && !h.doneToday ? (h.step ?? 1) : undefined,
  }));
  const order = { event: 0, task: 1, habit: 2, flow: 3 } as const;
  return [...events, ...tasks, ...habits, ...(src.flows ?? [])].sort((a, b) => a.minutes - b.minutes || order[a.kind] - order[b.kind] || a.title.localeCompare(b.title));
}
