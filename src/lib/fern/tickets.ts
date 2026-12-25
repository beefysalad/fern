// Ticket types and rules shared by the server, the browser and the assistant tools.
import { z } from "zod";
import { hasNul } from "./vault";

export type TicketStatus = "BACKLOG" | "NEXT" | "DOING" | "DONE";
export type TicketType = "BUG" | "FEATURE" | "IDEA" | "CHORE" | "EPIC";
export type TicketPriority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";
export type TicketSize = "SMALL" | "MEDIUM" | "LARGE";
export type TicketRef = { key: string; number: number };
/**
 * One ticket or project for good. A deleted project's code can be used again and its numbers start over, so what a page
 * changes is named by id too; the code alone is for reading, and for assistants, who read a ticket by its code.
 */
export type ExactTicket = TicketRef & { id: string };
export type ExactProject = { key: string; id: string };

export type ProjectView = {
  id: string; key: string; name: string; color: string; description: string | null; repoUrl: string | null; parked: boolean;
  /** When it was pinned to the sidebar. */
  pinnedAt: string | null;
  /** Its file name, for logoUrl. Null as well when this copy of Fern has no image storage. */
  logo: string | null;
  open: number; doing: number; done: number; total: number;
  current: { number: number; title: string; leftOff: string } | null;
  next: number; backlog: number;
  /** Open tickets past their due date, and those that wait on an open one. */
  overdue: number; blocked: number;
  /** The first open ticket due today or later. */
  nextDue: { number: number; title: string; dueDate: string } | null;
  /** Up to two tickets in Doing, latest changed first, or else the top of Next. */
  focus: { number: number; title: string; type: TicketType; leftOff: string; status: TicketStatus }[];
  /** Open tickets that are late or due within two weeks, soonest first. */
  due: DueTicket[];
  /** The day it is for the person, which decides what is late. */
  today: string;
  /** When any of its tickets, or a note on one, last changed. */
  lastActivity: string;
};
export type DueTicket = { number: number; title: string; type: TicketType; priority: TicketPriority | null; dueDate: string; blocked: boolean };

export type TicketFields = {
  priority: TicketPriority | null; prUrl: string | null; branch: string | null; dueDate: string | null; size: TicketSize | null;
  labels: string[]; shipsIn: string | null; environment: string | null; pageId: string | null; linkUrl: string | null;
  startDate: string | null; issueUrl: string | null;
  /** Numbers of tickets in the same project. `relatesTo` reads the same from both sides. */
  blockedBy: number[]; relatesTo: number[];
  /** Its epic, or the ticket it is a part of. */
  parent: number | null;
};

export type TicketCard = TicketFields & {
  id: string; key: string; number: number; title: string; status: TicketStatus; type: TicketType; leftOff: string;
  showOnToday: boolean; doneAt: string | null; createdAt: string; steps: { done: number; total: number } | null;
  /** The blocking tickets that are not done yet. */
  waitsOn: number[];
  /** Closed without being done; only ever true in Done. */
  wontDo: boolean;
  /** Only an epic has one. */
  color: string | null;
  noteCount: number;
  /** When anything about it last changed, a note included. */
  updatedAt: string;
};

export type TicketHistoryView = { id: string; /** GITHUB wrote a comment that came along with an imported issue. */ actor: "OWNER" | "ASSISTANT" | "GITHUB"; actorName: string | null; text: string; createdAt: string };
export type TicketNoteView = TicketHistoryView & { editedAt: string | null };
export type SubTicket = { number: number; title: string; status: TicketStatus; wontDo: boolean };

export type TicketDetail = TicketCard & {
  description: string; revision: number;
  page: { id: string; title: string; trashed: boolean } | null;
  /** Both oldest first. */
  notes: TicketNoteView[]; history: TicketHistoryView[];
  /** The tickets that wait on this one. */
  blocks: number[];
  subTickets: SubTicket[];
};

/** Where a moved card lands in its column; `before` and `after` are ticket ids. */
export type Place = "top" | { before: string } | { after: string };

export const TICKET_LIMITS = {
  key: /^[A-Z]{2,5}$/, projectName: 40, projectDescription: 500, title: 200, description: 20000, leftOff: 500, branch: 200,
  labels: 10, label: 30, shipsIn: 40, environment: 120, activity: 10000, links: 20, deletedDays: 30, doneShown: 20, bulk: 200, doingNudge: 2, url: 2000, pageId: 100,
} as const;

export const STATUSES: { value: TicketStatus; label: string }[] = [
  { value: "BACKLOG", label: "Backlog" }, { value: "NEXT", label: "Next" }, { value: "DOING", label: "Doing" }, { value: "DONE", label: "Done" },
];

export const TYPES: { value: TicketType; label: string }[] = [
  { value: "BUG", label: "Bug" }, { value: "FEATURE", label: "Feature" }, { value: "IDEA", label: "Idea" }, { value: "CHORE", label: "Chore" },
  { value: "EPIC", label: "Epic" },
];

/** What a line of quick add or the board can hold. An epic is not a card there. */
export const WORK_TYPES = TYPES.filter((t) => t.value !== "EPIC");

export const PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: "URGENT", label: "Urgent" }, { value: "HIGH", label: "High" }, { value: "MEDIUM", label: "Medium" }, { value: "LOW", label: "Low" },
];

export const SIZES: { value: TicketSize; label: string }[] = [
  { value: "SMALL", label: "Small" }, { value: "MEDIUM", label: "Medium" }, { value: "LARGE", label: "Large" },
];

export const PROJECT_COLORS: readonly string[] = ["#7a2fc2", "#2383e2", "#0f7b6c", "#d9730d", "#c2407a", "#b08900"];

/** The description a new ticket of each type can start from. */
export const TEMPLATES: Record<TicketType, string> = {
  BUG: "## What happens\n\n\n## Steps\n1. \n2. \n\n## What should happen\n",
  FEATURE: "## Why I want this\n\n\n## Done when\n- [ ] \n- [ ] \n",
  IDEA: "## The idea\n\n\n## Worth it if\n",
  CHORE: "## What needs doing\n- [ ] \n",
  EPIC: "## Goal\n\n\n## In scope\n- \n",
};

/** `NEW` is refused because /projects/new is a page. */
const isKey = (key: string) => TICKET_LIMITS.key.test(key) && key !== "NEW";

/** A key from the name's initials, or its first letters; empty when the name gives no usable one. */
export function suggestKey(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z\s]/g, "").split(/\s+/).filter(Boolean);
  const key = (words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "")).slice(0, 4);
  return isKey(key) ? key : "";
}

export const refOf = (t: TicketRef): string => `${t.key}-${t.number}`;

/** A ticket as the name of a Flow session, which holds 120 characters. Never ends in half an emoji. */
export const flowLabelOf = (t: TicketRef & { title: string }): string => `${refOf(t)} ${t.title}`.slice(0, 120).replace(/[\uD800-\uDBFF]$/, "").trimEnd();

export function parseRef(text: string): TicketRef | null {
  const match = /^([a-z]{2,5})-([1-9]\d*)$/i.exec(text.trim());
  if (!match) return null;
  const number = Number(match[2]);
  // Larger numbers do not fit the database column.
  return number <= 2147483647 ? { key: match[1].toUpperCase(), number } : null;
}

function gitHubNumber(url: string, kind: "pull" | "issues"): number | null {
  const match = /^https:\/\/github\.com\/[^/\s?#]+\/[^/\s?#]+\/(pull|issues)\/([1-9]\d*)(?:[/?#]\S*)?$/i.exec(url);
  return match?.[1].toLowerCase() === kind ? Number(match[2]) : null;
}
export const prNumber = (url: string): number | null => gitHubNumber(url, "pull");
export const issueNumber = (url: string): number | null => gitHubNumber(url, "issues");

const noNul = (text: string) => !hasNul(text);
const NUL_MESSAGE = "Text cannot contain the NUL character";

const text = (label: string, max: number) =>
  z.string({ error: `${label} must be text` })
    .max(max, `${label} is at most ${max} characters`)
    .refine(noNul, NUL_MESSAGE);

/** Trimmed, with at least one character. */
const required = (label: string, max: number) =>
  z.string({ error: `${label} must be text` }).trim().min(1, `${label} is needed`).pipe(text(label, max));

/** Trimmed; empty or null clears the field. */
const optional = <T extends z.ZodType<string, string>>(label: string, rule: T) =>
  z.string({ error: `${label} must be text` }).trim().nullable()
    .transform((value) => value || null)
    .pipe(rule.nullable());

const optionalText = (label: string, max: number) => optional(label, text(label, max));

function isWebUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value) || /[\s\u0000-\u001F\u007F]/.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

const webUrl = (label: string) => text(label, TICKET_LIMITS.url).refine(isWebUrl, `${label} must start with http:// or https://`);

const flag = (label: string) => z.boolean({ error: `${label} must be true or false` });

const strict = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape, {
    error: (issue) => (issue.code === "unrecognized_keys" ? `Unknown field: ${issue.keys.join(", ")}` : "Expected a set of fields"),
  });

const projectShape = {
  name: required("A name", TICKET_LIMITS.projectName),
  color: z.enum(PROJECT_COLORS, { error: "Pick one of the project colors" }),
  description: optionalText("A description", TICKET_LIMITS.projectDescription).optional(),
  repoUrl: optional("A repository link", webUrl("A repository link")).optional(),
};

export const projectInputSchema = strict({
  key: z.string({ error: "A short code must be text" }).refine(isKey, "A short code is 2 to 5 capital letters, and not NEW"),
  ...projectShape,
});

/** The key is left out on purpose: it cannot change after creation. */
export const projectPatchSchema = strict({
  name: projectShape.name.optional(),
  color: projectShape.color.optional(),
  description: projectShape.description,
  repoUrl: projectShape.repoUrl,
  parked: flag("Parked").optional(),
  pinned: flag("Pinned").optional(),
});

export type ProjectInput = z.input<typeof projectInputSchema>;
export type ProjectPatch = z.input<typeof projectPatchSchema>;

const typeSchema = z.enum(["BUG", "FEATURE", "IDEA", "CHORE", "EPIC"], { error: "Type must be Bug, Feature, Idea, Chore or Epic" });
export const statusSchema = z.enum(["BACKLOG", "NEXT", "DOING", "DONE"], { error: "Status must be Backlog, Next, Doing or Done" });

const labelSchema = required("A label", TICKET_LIMITS.label);
export const LABELS_MESSAGE = `At most ${TICKET_LIMITS.labels} labels`;
const labelsSchema = z.array(labelSchema, { error: "Labels must be a list" })
  .transform((labels) => [...new Set(labels)])
  .pipe(z.array(z.string()).max(TICKET_LIMITS.labels, LABELS_MESSAGE));

const titleSchema = required("A title", TICKET_LIMITS.title);
// Markdown is stored exactly as typed, so it is never trimmed.
const descriptionSchema = text("A description", TICKET_LIMITS.description);

const ticketNumber = (label: string) => {
  const error = `${label} must be a ticket number`;
  return z.int({ error }).positive(error).max(2147483647, error);
};
export const LINKS_MESSAGE = `A ticket can have at most ${TICKET_LIMITS.links} links`;
const ticketNumbers = (label: string) =>
  z.array(ticketNumber(label), { error: `${label} must be a list of ticket numbers` })
    .transform((numbers) => [...new Set(numbers)])
    .pipe(z.array(z.number()).max(TICKET_LIMITS.links, LINKS_MESSAGE));

/** Everything a ticket has besides its title, description, left off and status. */
const fieldShape = {
  type: typeSchema.optional(),
  showOnToday: flag("Show on Today").optional(),
  priority: z.enum(["URGENT", "HIGH", "MEDIUM", "LOW"], { error: "Priority must be Urgent, High, Medium or Low" }).nullable().optional(),
  prUrl: optional("A pull request link", webUrl("A pull request link")
    .refine((url) => prNumber(url) !== null, "A pull request link looks like https://github.com/owner/repo/pull/1")).optional(),
  branch: optionalText("A branch", TICKET_LIMITS.branch).optional(),
  dueDate: optional("A due date", z.iso.date("A due date looks like 2026-12-31")).optional(),
  size: z.enum(["SMALL", "MEDIUM", "LARGE"], { error: "Size must be Small, Medium or Large" }).nullable().optional(),
  labels: labelsSchema.optional(),
  startDate: optional("A start date", z.iso.date("A start date looks like 2026-12-31")).optional(),
  issueUrl: optional("A GitHub issue link", webUrl("A GitHub issue link")
    .refine((url) => issueNumber(url) !== null, "A GitHub issue link looks like https://github.com/owner/repo/issues/1")).optional(),
  parent: ticketNumber("Epic or parent").nullable().optional(),
  blockedBy: ticketNumbers("Blocked by").optional(),
  relatesTo: ticketNumbers("Relates to").optional(),
  color: z.enum(PROJECT_COLORS, { error: "Pick one of the epic colors" }).nullable().optional(),
  shipsIn: optionalText("A version", TICKET_LIMITS.shipsIn).optional(),
  environment: optionalText("An environment", TICKET_LIMITS.environment).optional(),
  pageId: optionalText("A page", TICKET_LIMITS.pageId).optional(),
  linkUrl: optional("A link", webUrl("A link")).optional(),
};

export const WONT_DO_MESSAGE = "Only a ticket in Done can be Won't do";
export const DATES_MESSAGE = "The start date is after the due date";
type Dates = { startDate?: string | null; dueDate?: string | null };
export const datesInOrder = ({ startDate, dueDate }: Dates): boolean => !startDate || !dueDate || startDate <= dueDate;

export const ticketInputSchema = strict({
  title: titleSchema,
  description: descriptionSchema.optional(),
  status: statusSchema.optional(),
  wontDo: flag("Won't do").optional(),
  ...fieldShape,
}).refine(datesInOrder, DATES_MESSAGE).refine((input) => !input.wontDo || input.status === "DONE", WONT_DO_MESSAGE);

export const ticketPatchSchema = strict(fieldShape).refine(datesInOrder, DATES_MESSAGE);

export type TicketInput = z.input<typeof ticketInputSchema>;
export type TicketPatch = z.input<typeof ticketPatchSchema>;

/** What a move can change besides the column, because board lanes are drawn by it. */
export const laneFieldsSchema = strict({ type: fieldShape.type, priority: fieldShape.priority, parent: fieldShape.parent });
export type LaneFields = z.input<typeof laneFieldsSchema>;

/** What can be changed on many tickets at once. Color and Today are for undoing a change that dropped them. */
export const bulkFieldsSchema = strict({
  type: fieldShape.type, priority: fieldShape.priority, size: fieldShape.size, labels: fieldShape.labels, dueDate: fieldShape.dueDate,
  parent: fieldShape.parent, color: fieldShape.color, showOnToday: fieldShape.showOnToday,
});
export type BulkFields = z.input<typeof bulkFieldsSchema>;
export type TicketName = { id: string; number: number };
/** One label put on or taken off. The others stay as they are stored, also those this browser has not seen yet. */
export const labelChangeSchema = strict({ name: labelSchema, on: z.boolean() });
export type LabelChange = z.input<typeof labelChangeSchema>;
export const withLabel = (labels: string[], { name, on }: LabelChange): string[] =>
  on ? (labels.includes(name) ? labels : [...labels, name]) : labels.filter((label) => label !== name);
/** One ticket's part of a change to many. */
export type BulkChange = TicketName & {
  move?: { status: TicketStatus; place?: Place; wontDo?: boolean }; patch?: BulkFields; label?: LabelChange;
};
/** What a move or a change to many can alter on a ticket, as it is stored. */
export type Stored = Pick<TicketCard, "type" | "status" | "wontDo" | "priority" | "size" | "labels" | "dueDate" | "parent" | "color" | "showOnToday" | "doneAt">;
/** What a change did to one ticket, as the server saw it. Undo sends it back. `above` and `below` were its neighbours, for one that `moved`. */
export type WasChanged = TicketName & { before: Stored; after: Stored; moved: boolean; above: string | null; below: string | null };
/** The fields a change altered, with what goes back into them. */
export const fieldsToUndo = ({ before, after }: WasChanged): Partial<Stored> =>
  Object.fromEntries(Object.entries(before).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(after[field as keyof Stored])));
/** What puts a ticket back beside a neighbour it had, or else on top. */
export const placeBack = ({ above, below }: Pick<WasChanged, "above" | "below">, column: string[]): Place =>
  above && column.includes(above) ? { after: above } : below && column.includes(below) ? { before: below } : "top";

/** A save of the description says which revision it was typed over. */
export const descriptionSaveSchema = strict({ text: descriptionSchema, baseRevision: z.int({ error: "A revision must be a whole number" }) });

const previous = z.string({ error: "The previous value must be text" });

const leftOffSchema = z.string({ error: "Where you left off must be text" }).trim()
  .pipe(text("Where you left off", TICKET_LIMITS.leftOff));

/** The title and left off are short, so their saves send the value they replace instead of a revision. */
export const shortTextSaveSchema = z.discriminatedUnion("field", [
  strict({ field: z.literal("title"), text: titleSchema, previous }),
  strict({ field: z.literal("leftOff"), text: leftOffSchema, previous }),
], { error: "Only the title and left off are saved this way" });

export const noteSchema = required("A note", TICKET_LIMITS.activity);

/** The cards of one column in the order given by the server, except Done: newest finished first. */
export function sortColumn(cards: TicketCard[], status: TicketStatus): TicketCard[] {
  const column = cards.filter((card) => card.status === status);
  return status === "DONE" ? column.sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? "")) : column;
}

/** What the server will do with a move, so the board can show it at once. Without `wontDo` a ticket that stays in Done keeps it. */
export function placeCard(cards: TicketCard[], id: string, status: TicketStatus, place: Place, wontDo?: boolean): TicketCard[] {
  const card = cards.find((c) => c.id === id);
  if (!card) return cards;
  const done = status === "DONE";
  const moved: TicketCard = {
    ...card,
    status,
    doneAt: done ? (card.doneAt ?? new Date().toISOString()) : null,
    showOnToday: done ? false : card.showOnToday,
    wontDo: done && (wontDo ?? card.wontDo),
  };
  const rest = cards.filter((c) => c.id !== id);
  let index = -1;
  if (place !== "top") {
    const neighbour = "before" in place ? place.before : place.after;
    const found = rest.findIndex((c) => c.id === neighbour && c.status === status);
    if (found >= 0) index = "before" in place ? found : found + 1;
  }
  // The top, also when the neighbour has gone or moved.
  if (index < 0) index = rest.findIndex((c) => c.status === status);
  if (index < 0) index = rest.length;
  return [...rest.slice(0, index), moved, ...rest.slice(index)];
}
