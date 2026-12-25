/** What the home shows about your day. Only shapes and states: no names, no amounts. Those are on the cards you open. */
import type { Cell } from "@/lib/fern/habit-rules";

export type Light = "morning" | "day" | "sunset" | "night";
export type Plants = "dry" | "usual" | "bloom";
export type Day = {
  light: Light;
  plants: Plants;
  /** Today's tasks on the whiteboard, true once done. Null keeps the board as it always looked. */
  board: readonly boolean[] | null;
  /** A ticket is in Doing: the purple note. */
  ticket: boolean;
  /** A bill is due soon: the envelope on the hallway table. */
  mail: boolean;
  /** What you earned: cups in the gym and pictures in the office. */
  cups: number;
  epics: number;
  /** Books on your finished shelf. Null keeps it full, as it always looked. */
  books: number | null;
};
export const PLAIN_DAY: Day = { light: "day", plants: "usual", board: null, ticket: false, mail: false, cups: 0, epics: 0, books: null };

/** `minutes` after midnight, on the person's own clock. */
export const lightAt = (minutes: number): Light => (minutes < 300 || minutes >= 1110 ? "night" : minutes < 480 ? "morning" : minutes < 1020 ? "day" : "sunset");

/** How many habit check-offs were kept in the last 7 days. Rest days, skips and what can still be done today do not count. */
export function keptThisWeek(habits: readonly { cells: readonly Cell[] }[]): { kept: number; of: number } {
  const cells = habits.flatMap((h) => h.cells.slice(-7)).filter((c) => c === "done" || c === "part" || c === "miss");
  return { kept: cells.filter((c) => c === "done").length, of: cells.length };
}

/** Someone who only just started is not told off for one missed day. */
export const plantsFor = ({ kept, of }: { kept: number; of: number }): Plants => (of < 3 ? "usual" : kept / of >= 0.7 ? "bloom" : kept / of < 0.4 ? "dry" : "usual");

type Task = { done: boolean; due: number | null };
/** Today's tasks, and older ones that are still open: open ones first. */
export const todaysTasks = <T extends Task>(tasks: readonly T[]): T[] =>
  tasks.filter((t) => t.due === 0 || (t.due !== null && t.due < 0 && !t.done)).sort((a, b) => Number(a.done) - Number(b.done));

/** How many days ahead a bill puts an envelope on the table. */
const SOON = 3;
export const dueSoon = <T extends { due: number; paid: boolean }>(bills: readonly T[]): T[] => bills.filter((b) => !b.paid && b.due <= SOON).sort((a, b) => a.due - b.due);
export const whenDue = (days: number): string =>
  days < 0 ? `${-days} ${days === -1 ? "day" : "days"} late` : days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `Due in ${days} days`;

/** What is finished in Vault, newest first. */
export const finished = <T extends { doneAt: string | null }>(items: readonly T[]): T[] => items.filter((i) => i.doneAt !== null).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
