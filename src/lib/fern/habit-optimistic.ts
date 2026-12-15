import type { HabitSummary } from "@/server/habits";
import type { HabitAction } from "./habit-input";

export type HabitFields = Pick<HabitSummary, "doneToday" | "amountToday" | "skippedToday" | "dueToday">;

export const habitFields = (h: HabitSummary): HabitFields => ({
  doneToday: h.doneToday, amountToday: h.amountToday, skippedToday: h.skippedToday, dueToday: h.dueToday,
});

/** What today's tile says after `action`, mirroring `logHabit` on the server. Other days are left alone. */
export function applyHabitAction(h: HabitSummary, action: HabitAction, day: string, today: string): HabitSummary {
  if (day !== today) return h;
  const done = (amountToday: number | null, doneToday: boolean): HabitSummary => ({
    ...h, amountToday, doneToday, skippedToday: false, dueToday: h.skippedToday || h.dueToday || doneToday,
  });
  const open = (): HabitSummary => ({ ...h, amountToday: null, doneToday: false, skippedToday: false, dueToday: h.skippedToday ? true : h.dueToday });
  const skipped = (): HabitSummary => ({ ...h, amountToday: null, doneToday: false, skippedToday: true, dueToday: false });
  switch (action.type) {
    case "toggle": return h.doneToday ? open() : done(h.target, true);
    case "done": return h.doneToday ? h : done(h.target, true);
    case "open": return open();
    case "skip": return h.skippedToday ? open() : skipped();
    case "skip-set": return h.skippedToday ? h : skipped();
    case "add": {
      if (h.target == null) return h;
      if (action.refuseIfSkipped && h.skippedToday) return h;
      const current = h.skippedToday ? 0 : h.amountToday ?? (h.doneToday ? h.target : 0);
      const next = Math.max(0, current + action.amount);
      return next === 0 ? open() : done(next, next >= h.target);
    }
  }
}
