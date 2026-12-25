// What the list shows, in which order, and what a change to the picked tickets means.
import { epicOf, lanesOf, type ListGroup, type Lane, type Sort, type SortKey } from "./board-view";
import {
  PRIORITIES, refOf, SIZES, sortColumn, STATUSES, TICKET_LIMITS, TYPES,
  type BulkChange, type BulkFields, type TicketCard, type TicketPriority, type TicketSize, type TicketStatus, type TicketType,
} from "./tickets";

const placeIn = (options: { value: string }[], value: string | null) => (value === null ? null : options.findIndex((o) => o.value === value));

/** What a column is sorted by. Null is an empty field, which goes last either way. */
function sortValue(t: TicketCard, by: SortKey, all: TicketCard[]): string | number | null {
  switch (by) {
    case "type": return placeIn(TYPES, t.type);
    case "number": return t.number;
    case "title": return t.title.toLowerCase();
    case "status": return placeIn(STATUSES, t.status);
    // The most urgent and the largest first when it goes down.
    case "priority": return t.priority && -placeIn(PRIORITIES, t.priority)!;
    case "size": return placeIn(SIZES, t.size);
    case "parent": return (all.find((p) => p.number === t.parent)?.title.toLowerCase()) ?? null;
    case "labels": return t.labels.length ? t.labels.join(", ").toLowerCase() : null;
    case "due": return t.dueDate;
    case "updated": return t.updatedAt;
  }
}

/** Without a sort, the order of the board: by column, then by place in it. */
export function sortTickets(tickets: TicketCard[], sort: Sort | null, all: TicketCard[]): TicketCard[] {
  const inOrder = STATUSES.flatMap(({ value }) => sortColumn(tickets, value));
  if (!sort) return inOrder;
  const keyed = inOrder.map((t) => ({ t, value: sortValue(t, sort.by, all) }));
  return keyed.sort((a, b) => {
    if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
    const order = typeof a.value === "number" ? a.value - (b.value as number) : a.value.localeCompare(String(b.value));
    return sort.down ? -order : order;
  }).map(({ t }) => t);
}

/** Pressing a header sorts by it, then the other way, then not at all. The useful end comes first. */
export function nextSort(sort: Sort | null, by: SortKey): Sort | null {
  const first = by === "priority" || by === "updated";
  if (sort?.by !== by) return { by, down: first };
  return sort.down === first ? { by, down: !first } : null;
}

/** The groups of the list without epics, which are headings here. `hiddenDone` finished tickets are left out until asked for. */
export function listGroups(visible: TicketCard[], all: TicketCard[], { group, sort, allDone, narrowed }: { group: ListGroup; sort: Sort | null; allDone: boolean; narrowed: boolean }): { groups: Lane[]; hiddenDone: number } {
  const work = visible.filter((t) => t.type !== "EPIC");
  const done = sortColumn(work, "DONE");
  const left = new Set(allDone ? [] : done.slice(TICKET_LIMITS.doneShown).map((t) => t.id));
  const shown = sortTickets(work.filter((t) => !left.has(t.id)), sort, all);
  if (group === "status") {
    const groups = STATUSES.map(({ value, label }) => ({ id: value, name: label, tickets: shown.filter((t) => t.status === value) }));
    return { groups: groups.filter((g) => g.tickets.length), hiddenDone: left.size };
  }
  // An epic that has no tickets yet can only be reached from here.
  const lanes = lanesOf(group, shown, all, narrowed && group === "epic" ? false : narrowed);
  return {
    groups: lanes.filter((lane) => lane.tickets.length || (lane.epic && (!narrowed || visible.includes(lane.epic)))),
    hiddenDone: left.size,
  };
}

/** The picked ids after a press on `id`. With Shift, everything from the last one pressed is set the same way. */
export function pickRange(order: string[], picked: ReadonlySet<string>, id: string, last: string | null, shift: boolean): Set<string> {
  const next = new Set(picked);
  const on = !picked.has(id);
  const [from, to] = [last === null ? -1 : order.indexOf(last), order.indexOf(id)];
  const range = shift && from >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [id];
  for (const one of range) if (on) next.add(one); else next.delete(one);
  return next;
}

export type StatusPick = TicketStatus | "WONT_DO";
export type Edit =
  | { field: "status"; value: StatusPick } | { field: "type"; value: TicketType } | { field: "priority"; value: TicketPriority | null }
  | { field: "size"; value: TicketSize | null } | { field: "parent"; value: number | null } | { field: "due"; value: string | null }
  | { field: "label"; value: string; on: boolean };

const nameIn = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)!.label;

function fieldsOf(t: TicketCard, edit: Exclude<Edit, { field: "status" }>): BulkFields | null {
  switch (edit.field) {
    case "type": return t.type === edit.value ? null : { type: edit.value };
    case "priority": return t.priority === edit.value ? null : { priority: edit.value };
    case "size": return t.size === edit.value ? null : { size: edit.value };
    case "parent": return t.parent === edit.value ? null : { parent: edit.value };
    case "due": return t.dueDate === edit.value ? null : { dueDate: edit.value };
    case "label": {
      if (t.labels.includes(edit.value) === edit.on) return null;
      return { labels: edit.on ? [...t.labels, edit.value] : t.labels.filter((label) => label !== edit.value) };
    }
  }
}

function saying(edit: Edit): string {
  switch (edit.field) {
    case "status": return edit.value === "WONT_DO" ? "closed as Won't do" : `moved to ${nameIn(STATUSES, edit.value)}`;
    case "type": return `changed to ${nameIn(TYPES, edit.value)}`;
    case "priority": return edit.value ? `set to ${nameIn(PRIORITIES, edit.value)} priority` : "set to no priority";
    case "size": return edit.value ? `set to ${nameIn(SIZES, edit.value)}` : "set to no size";
    case "parent": return edit.value === null ? "taken out" : "moved";
    case "due": return edit.value ? "given a due date" : "left without a due date";
    case "label": return edit.on ? `labeled ${edit.value}` : `no longer labeled ${edit.value}`;
  }
}

/** One edit as a change to each ticket it alters, and what to say about it. Tickets are in the order they are shown. */
export function bulkEdit(tickets: TicketCard[], edit: Edit): { changes: BulkChange[]; message: string } {
  const picked = new Set(tickets.map((t) => t.number));
  const changes: BulkChange[] = [];
  for (const t of tickets) {
    const { id, number } = t;
    if (edit.field === "status") {
      const wontDo = edit.value === "WONT_DO";
      const status = wontDo ? "DONE" : edit.value as TicketStatus;
      if (t.status !== status || t.wontDo !== wontDo) changes.push({ id, number, move: status === "DONE" ? { status, wontDo } : { status } });
      continue;
    }
    // A part goes where its ticket goes, and stays a part of it.
    if (edit.field === "parent" && t.parent !== null && picked.has(t.parent)) continue;
    const patch = fieldsOf(t, edit);
    if (patch) changes.push({ id, number, patch });
  }
  // Each goes to the top of its column, so the last one sent ends up first.
  if (edit.field === "status") changes.reverse();
  const only = changes.length === 1 ? tickets.find((t) => t.id === changes[0].id)! : null;
  return { changes, message: `${only ? refOf(only) : `${changes.length} tickets`} ${saying(edit)}` };
}

/** The value all of them have, or undefined when they differ. */
export function common<T>(tickets: TicketCard[], read: (t: TicketCard) => T): T | undefined {
  const values = new Set(tickets.map(read));
  return values.size === 1 ? [...values][0] : undefined;
}

/** What the epic column of a row shows: the ticket it is a part of, or else its epic. */
export function above(t: TicketCard, all: TicketCard[]): { epic: TicketCard | null; parent: TicketCard | null } {
  const parent = t.parent === null ? undefined : all.find((p) => p.number === t.parent);
  return parent && parent.type !== "EPIC" ? { epic: null, parent } : { epic: epicOf(t, all), parent: null };
}
