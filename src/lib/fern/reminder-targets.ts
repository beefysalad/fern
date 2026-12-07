import { addDays } from "./dates";
import type { RemindTarget } from "./reminders";
import { usd } from "./utils";

type TaskLike = { id: string; title: string; due: number | null; time: number | null; done: boolean; list: string };
type EventLike = { id: string; title: string; day: number; start: number; url?: string };
type BillLike = { id: string; name: string; cat: string; amt: number; ymd: string; paid: boolean };
type SubLike = { id: string; name: string; amt: number; ymd: string };
type HabitLike = { id: string; name: string; timeMinutes: number | null; dueToday: boolean; doneToday: boolean; skippedToday: boolean };

const isSaved = (id: string) => !id.startsWith("tmp-");

/** Flattens everything a reminder can point at into one list, so the rules for firing live in one place. */
export function buildTargets(today: string, src: { tasks: TaskLike[]; events: EventLike[]; bills: BillLike[]; subs: SubLike[]; habits: HabitLike[] }): RemindTarget[] {
  return [
    ...src.tasks.filter((t) => t.due != null && isSaved(t.id)).map((t): RemindTarget => ({ type: "TASK", id: t.id, title: t.title, ymd: addDays(today, t.due!), minutes: t.time, done: t.done, detail: t.list })),
    ...src.events.filter((e) => isSaved(e.id)).map((e): RemindTarget => ({ type: "EVENT", id: e.id, title: e.title, ymd: addDays(today, e.day), minutes: e.start, url: e.url ?? null })),
    ...src.bills.map((b): RemindTarget => ({ type: "BILL", id: b.id, title: b.name, ymd: b.ymd, minutes: null, done: b.paid, detail: `${usd(b.amt)} · ${b.cat}` })),
    ...src.subs.map((s): RemindTarget => ({ type: "SUBSCRIPTION", id: s.id, title: s.name, ymd: s.ymd, minutes: null, detail: usd(s.amt) })),
    // Habits only remind on days they are due, and stop once done or skipped.
    ...src.habits.filter((h) => h.dueToday && h.timeMinutes != null).map((h): RemindTarget => ({ type: "HABIT", id: h.id, title: h.name, ymd: today, minutes: h.timeMinutes, done: h.doneToday || h.skippedToday })),
  ];
}
