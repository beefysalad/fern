import "server-only";
import { diffDays } from "@/lib/fern/dates";
import type { ListName, Task } from "@/lib/fern/types";
import type { ServerList, ServerTask } from "./tasks";

const LIST_NAMES: ListName[] = ["Work", "Personal", "Health", "Home"];
const asListName = (name: string | null): ListName => (LIST_NAMES.includes(name as ListName) ? (name as ListName) : "Personal");

/** Converts saved tasks into the shape the screens use: "due" is whole days from today in the user's zone. */
export function toClientTasks(tasks: ServerTask[], today: string): Task[] {
  return tasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description ?? undefined,
    due: t.dueDate ? diffDays(t.dueDate, today) : null,
    time: t.dueTime,
    done: t.done,
    status: t.status,
    list: asListName(t.listName),
  }));
}

export function listIdsByName(lists: ServerList[]): Partial<Record<ListName, string>> {
  const out: Partial<Record<ListName, string>> = {};
  for (const l of lists) if (LIST_NAMES.includes(l.name as ListName)) out[l.name as ListName] = l.id;
  return out;
}
