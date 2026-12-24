// What Today says when tickets are on it. Tickets span days, so task counts and task progress never include them.
import type { TicketStatus } from "./tickets";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** `tasks` are the ones due by today, done or not. `clear` is the small tile that stands for an empty Focus card. */
export function focusView(tasks: { total: number; open: number }, tickets: number) {
  return { clear: tasks.total === 0 && tickets === 0, progress: tasks.total > 0, allDone: tasks.total > 0 && tasks.open === 0 && tickets === 0 };
}

/** `day` is what the ring counts: the tasks and habits planned for today. */
export function wrapUpView(open: { tasks: number; habits: number }, tickets: number, day: { finished: number; total: number }): { empty: boolean; title: string; note: string } {
  const counted = open.tasks + open.habits;
  const title = day.total ? `You finished ${day.finished} of ${day.total} things today`
    : tickets && !counted ? "No tasks or habits today"
      : "Nothing was planned today";
  const note = counted ? `${count(open.tasks, "task")} and ${count(open.habits, "habit")} are still open. Move them, or tick them off now.`
    : tickets ? `${count(tickets, "ticket")} ${tickets === 1 ? "is" : "are"} still open.`
      : "Everything is done. Enjoy your evening.";
  return { empty: counted + tickets === 0, title, note };
}

/** A ticket that was Done before it was checked off (a board or an assistant was first) has nothing to go back to. */
export const canUndo = (before: { status: TicketStatus }) => before.status !== "DONE";
