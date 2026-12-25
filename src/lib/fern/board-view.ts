// How a project's board is narrowed, split into lanes and drawn, and what this browser remembers of that.
import { z } from "zod";
import type { DraftStore } from "./page-drafts";
import { PRIORITIES, refOf, WORK_TYPES, type LaneFields, type TicketCard, type TicketPriority, type TicketType } from "./tickets";

export type Group = "" | "epic" | "priority" | "type";
export const GROUPS: { value: Group; label: string }[] = [{ value: "", label: "No groups" }, { value: "epic", label: "By epic" }, { value: "priority", label: "By priority" }, { value: "type", label: "By type" }];

export type CardField = "epic" | "labels" | "leftOff" | "progress" | "due" | "links";
export const CARD_FIELDS: { value: CardField; label: string }[] = [
  { value: "epic", label: "Epic" }, { value: "labels", label: "Labels" }, { value: "leftOff", label: "Where I left off" },
  { value: "progress", label: "Sub-tickets and steps" }, { value: "due", label: "Due date" }, { value: "links", label: "Pull request and notes" },
];

/** Each kind is "any of these", and empty is "all". Epic 0 is "no epic". */
export type Filters = { types: TicketType[]; priorities: (TicketPriority | "NONE")[]; labels: string[]; epics: number[] };
export const NO_FILTERS: Filters = { types: [], priorities: [], labels: [], epics: [] };
export const PRIORITY_CHOICES: { value: TicketPriority | "NONE"; label: string }[] = [...PRIORITIES, { value: "NONE", label: "No priority" }];

/** The epic a ticket is in, by itself or through the ticket it is a part of. */
export function epicOf(ticket: Pick<TicketCard, "parent">, all: TicketCard[]): TicketCard | null {
  const up = (from: Pick<TicketCard, "parent">) => (from.parent === null ? undefined : all.find((t) => t.number === from.parent));
  const parent = up(ticket);
  if (!parent || parent.type === "EPIC") return parent ?? null;
  const above = up(parent);
  return above?.type === "EPIC" ? above : null;
}

/** An epic counts as in itself, so that the list shows it with its tickets. */
export function passes(ticket: TicketCard, { types, priorities, labels, epics }: Filters, all: TicketCard[]): boolean {
  return (!types.length || types.includes(ticket.type))
    && (!priorities.length || priorities.includes(ticket.priority ?? "NONE"))
    && (!labels.length || ticket.labels.some((label) => labels.includes(label)))
    && (!epics.length || epics.includes(ticket.type === "EPIC" ? ticket.number : epicOf(ticket, all)?.number ?? 0));
}

/** Without the labels and epics that are gone, which could not be seen or taken off. */
export const usableFilters = (filters: Filters, all: TicketCard[]): Filters => ({
  ...filters,
  labels: filters.labels.filter((label) => all.some((t) => t.labels.includes(label))),
  epics: filters.epics.filter((epic) => epic === 0 || all.some((t) => t.number === epic && t.type === "EPIC")),
});

export const filterCount = (filters: Filters): number => Object.values(filters).reduce((sum, list) => sum + list.length, 0);

/** `id` is an epic's number (0 for none), a priority or a type. Without grouping there is one lane, "". */
export type Lane = { id: string; name: string; tickets: TicketCard[]; epic?: TicketCard };

/** `narrowed` leaves empty lanes out; otherwise they are there to drop in. */
export function lanesOf(group: Group, tickets: TicketCard[], all: TicketCard[], narrowed: boolean): Lane[] {
  if (!group) return [{ id: "", name: "", tickets }];
  const filled = (lane: Lane) => lane.tickets.length > 0;
  if (group === "epic") {
    const inEpic = Map.groupBy(tickets, (t) => epicOf(t, all)?.number ?? 0);
    const epics = all.filter((t) => t.type === "EPIC").sort((a, b) => Number(a.status === "DONE") - Number(b.status === "DONE") || a.number - b.number);
    return [
      ...epics.map((epic): Lane => ({ id: String(epic.number), name: epic.title, tickets: inEpic.get(epic.number) ?? [], epic })).filter((lane) => filled(lane) || (!narrowed && lane.epic!.status !== "DONE")),
      ...[{ id: "0", name: "No epic", tickets: inEpic.get(0) ?? [] }].filter((lane) => filled(lane) || !narrowed),
    ];
  }
  const lanes: Lane[] = group === "priority"
    ? PRIORITY_CHOICES.map((p) => ({ id: p.value, name: p.label, tickets: tickets.filter((t) => (t.priority ?? "NONE") === p.value) }))
    : WORK_TYPES.map((t) => ({ id: t.value, name: t.label, tickets: tickets.filter((card) => card.type === t.value) }));
  return narrowed ? lanes.filter(filled) : lanes;
}

/** The field that puts a ticket in a lane. */
export function laneFields(group: Group, lane: string): LaneFields {
  if (group === "epic") return { parent: Number(lane) || null };
  if (group === "priority") return { priority: lane === "NONE" ? null : lane as TicketPriority };
  return group === "type" ? { type: lane as TicketType } : {};
}

/** What moving a ticket to a lane changes; `fields` is null when it is in that lane already. */
export function laneMove(ticket: TicketCard, lane: string, group: Group, all: TicketCard[]): { fields: LaneFields | null } | { refused: string } {
  if (!group) return { fields: null };
  const now = group === "epic" ? String(epicOf(ticket, all)?.number ?? 0) : group === "priority" ? ticket.priority ?? "NONE" : ticket.type;
  if (now === lane) return { fields: null };
  const parent = group === "epic" && ticket.parent !== null ? all.find((t) => t.number === ticket.parent) : undefined;
  if (parent && parent.type !== "EPIC") return { refused: `${refOf(ticket)} is part of ${refOf(parent)}, so it stays in the same epic. Move ${refOf(parent)} instead.` };
  return { fields: laneFields(group, lane) };
}

export type View = "board" | "list" | "timeline";
export type ListGroup = Group | "status";
export const LIST_GROUPS: { value: ListGroup; label: string }[] = [GROUPS[0], { value: "status", label: "By status" }, ...GROUPS.slice(1)];

export type SortKey = "type" | "number" | "title" | "status" | "priority" | "size" | "parent" | "labels" | "due" | "updated";
export type Sort = { by: SortKey; down: boolean };
const SORT_KEYS = ["type", "number", "title", "status", "priority", "size", "parent", "labels", "due", "updated"] as const satisfies SortKey[];

export type BoardSetup = {
  view: View; group: Group; /** Card fields that are off. */ hidden: CardField[]; /** Folded lanes, as "group:lane". */ shut: string[]; filters: Filters;
  listGroup: ListGroup; /** Null is the order of the board. */ sort: Sort | null;
};
export const BLANK_SETUP: BoardSetup = { view: "board", group: "", hidden: [], shut: [], filters: NO_FILTERS, listGroup: "status", sort: null };

const some = <T extends string>(options: { value: T }[]) => z.array(z.enum(options.map((o) => o.value) as [T, ...T[]]));
const setupSchema = z.object({
  view: z.enum(["board", "list", "timeline"]),
  group: z.enum(["", "epic", "priority", "type"]).catch(""),
  hidden: some(CARD_FIELDS).catch([]),
  shut: z.array(z.string()).catch([]),
  listGroup: z.enum(["", "status", "epic", "priority", "type"]).catch("status"),
  sort: z.object({ by: z.enum(SORT_KEYS), down: z.boolean() }).nullable().catch(null),
  filters: z.object({ types: some(WORK_TYPES), priorities: some(PRIORITY_CHOICES), labels: z.array(z.string()), epics: z.array(z.number()) }).catch(NO_FILTERS),
});

const PREFIX = "fern.board.";
const keyOf = (userId: string, projectId: string) => `${PREFIX}${userId}.${projectId}`;

export function readSetup(store: DraftStore, userId: string, projectId: string): BoardSetup {
  try { return setupSchema.parse(JSON.parse(store.getItem(keyOf(userId, projectId)) ?? "null")); } catch { return BLANK_SETUP; }
}

export function writeSetup(store: DraftStore, userId: string, projectId: string, setup: BoardSetup): void {
  try { store.setItem(keyOf(userId, projectId), JSON.stringify(setup)); } catch { /* It still holds until the tab closes. */ }
}

/** On sign-out, for a shared device: filters name labels. */
export function clearSetups(store: DraftStore): void {
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) if (key?.startsWith(PREFIX)) store.removeItem(key);
  } catch { /* Nothing was stored either. */ }
}
