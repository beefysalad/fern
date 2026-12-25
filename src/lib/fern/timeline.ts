// Where dates fall on a project's timeline.
import { lanesOf, type Lane } from "./board-view";
import { addDays, diffDays } from "./dates";
import type { TicketCard } from "./tickets";

/** `px` is the width of a day. Every tick starts a week, a month or a quarter. */
export type Scale = { from: string; days: number; px: number; ticks: { day: string; x: number; label: string }[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_DAYS = 12 * 7;
const monthOf = (day: string) => Number(day.slice(5, 7));
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
/** The Monday on or before a day. 2024-01-01 was one. */
const weekStart = (day: string) => addDays(day, -((((diffDays(day, "2024-01-01")) % 7) + 7) % 7));

/** From a week before the first date to two weeks after the last, with today always on it. A date years away does not stretch it past two years back and three ahead. */
export function scaleOf(dates: string[], today: string): Scale {
  const [least, most] = [addDays(today, -730), addDays(today, 1095)];
  const inside = [today, ...dates].map((day) => (day < least ? least : day > most ? most : day)).sort();
  const first = addDays(inside[0], -7);
  const last = addDays(inside.at(-1)!, 14);
  const span = diffDays(last, first);
  const step = span <= 183 ? "week" : span <= 730 ? "month" : "quarter";
  const px = { week: 12, month: 4, quarter: 1.5 }[step];
  let from = step === "week" ? weekStart(first) : monthStart(first);
  while (step === "quarter" && monthOf(from) % 3 !== 1) from = monthStart(addDays(from, -1));
  const end = [last, addDays(from, MIN_DAYS)].sort()[1];
  const ticks: Scale["ticks"] = [];
  let day = from;
  for (let previous = ""; day < end; previous = day, day = step === "week" ? addDays(day, 7) : monthStart(addDays(day, step === "month" ? 31 : 93))) {
    const year = previous && previous.slice(0, 4) !== day.slice(0, 4) ? ` ${day.slice(0, 4)}` : "";
    ticks.push({ day, x: diffDays(day, from) * px, label: (step === "week" ? `${MONTHS[monthOf(day) - 1]} ${Number(day.slice(8))}` : MONTHS[monthOf(day) - 1]) + year });
  }
  // It ends where a tick would come, so the last one is as wide as the others.
  return { from, days: diffDays(day, from), px, ticks };
}

/** `mark` is one day, for a ticket with only one date. Null without dates. A bar past an end of the scale is cut there. */
export type Bar = { left: number; width: number; mark: boolean };
const LEAST = 14;

export function barOf({ startDate, dueDate }: Pick<TicketCard, "startDate" | "dueDate">, { from, days, px }: Scale): Bar | null {
  const [start, due] = [startDate ?? dueDate, dueDate ?? startDate];
  if (!start || !due) return null;
  // Cut as text: a year below 100 is stored, but cannot be counted with.
  const end = addDays(from, days);
  const [a, b] = [start, due].map((day) => (day < from ? 0 : day >= end ? days : diffDays(day, from)));
  const width = Math.max(LEAST, (Math.min(days, due < from ? 0 : b + 1) - a) * px);
  return { left: Math.min(a * px, days * px - LEAST), width, mark: start === due };
}

const firstDate = (t: TicketCard) => t.startDate ?? t.dueDate ?? "9999";

/** Epics with their tickets, first date first. Finished work is there only when it has dates. */
export function timelineLanes(visible: TicketCard[], all: TicketCard[], narrowed: boolean): Lane[] {
  const work = visible.filter((t) => t.type !== "EPIC" && (t.status !== "DONE" || t.startDate || t.dueDate));
  return lanesOf("epic", work, all, false)
    .filter((lane) => lane.tickets.length || (lane.epic && (!narrowed || visible.includes(lane.epic))))
    .map((lane) => ({ ...lane, tickets: [...lane.tickets].sort((a, b) => firstDate(a).localeCompare(firstDate(b))) }));
}
