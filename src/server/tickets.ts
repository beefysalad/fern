import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { toDbDate, todayIn } from "@/lib/fern/dates";
import { RefusedError } from "@/lib/fern/refused";
import { historyOf, type Tracked } from "@/lib/fern/ticket-history";
import { countSteps, setStepByText } from "@/lib/fern/ticket-markdown";
import {
  DATES_MESSAGE, datesInOrder, descriptionSaveSchema, laneFieldsSchema, parseRef, PROJECT_COLORS, shortTextSaveSchema, STATUSES, statusSchema, TICKET_LIMITS,
  ticketInputSchema, ticketPatchSchema, WONT_DO_MESSAGE,
  type ExactTicket, type LaneFields, type Place, type TicketCard, type TicketDetail, type TicketRef, type TicketStatus, type TicketType, type Stored, type WasChanged,
} from "@/lib/fern/tickets";
import { hasNul } from "@/lib/fern/vault";
import { applyLinks, mendParents, NO_TICKET, readLinks } from "./ticket-links";
import { lockProject, positionFor, ProjectNotFoundError, TICKET_ORDER, type Tx } from "./ticket-order";

export class TicketNotFoundError extends Error {
  constructor() { super("Ticket not found"); }
}
export type Actor = { kind: "OWNER" } | { kind: "ASSISTANT"; name: string | null };

const OWNER: Actor = { kind: "OWNER" };

export const cardInclude = {
  project: { select: { key: true } },
  parent: { select: { number: true, deletedAt: true } },
  linksFrom: { where: { to: { deletedAt: null } }, select: { kind: true, to: { select: { number: true } } } },
  linksTo: { where: { from: { deletedAt: null } }, select: { kind: true, from: { select: { number: true, status: true } } } },
  _count: { select: { activity: { where: { kind: "NOTE" } } } },
  activity: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
} satisfies Prisma.TicketInclude;
export const detailInclude = {
  ...cardInclude,
  page: { select: { id: true, title: true, deletedAt: true } },
  children: { where: { deletedAt: null }, select: { number: true, title: true, status: true, wontDo: true }, orderBy: { number: "asc" } },
  activity: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.TicketInclude;
type CardRow = Prisma.TicketGetPayload<{ include: typeof cardInclude }>;
type DetailRow = Prisma.TicketGetPayload<{ include: typeof detailInclude }>;

const inOrder = (numbers: number[]) => numbers.sort((a, b) => a - b);
export const dayOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

export function toCard(row: Omit<CardRow, "activity"> & { activity: { createdAt: Date }[] }): TicketCard {
  const blockers = row.linksTo.filter((l) => l.kind === "BLOCKS").map((l) => l.from);
  const related = [...row.linksTo.filter((l) => l.kind === "RELATES").map((l) => l.from), ...row.linksFrom.filter((l) => l.kind === "RELATES").map((l) => l.to)];
  return {
    id: row.id, key: row.project.key, number: row.number, title: row.title, status: row.status, type: row.type, leftOff: row.leftOff,
    priority: row.priority, prUrl: row.prUrl, branch: row.branch, dueDate: dayOf(row.dueDate),
    size: row.size, labels: row.labels, shipsIn: row.shipsIn, environment: row.environment,
    pageId: row.pageId, linkUrl: row.linkUrl, showOnToday: row.showOnToday, doneAt: row.doneAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), steps: countSteps(row.description),
    startDate: dayOf(row.startDate), issueUrl: row.issueUrl, wontDo: row.wontDo, color: row.color,
    parent: row.parent && !row.parent.deletedAt ? row.parent.number : null,
    blockedBy: inOrder(blockers.map((b) => b.number)), relatesTo: inOrder(related.map((t) => t.number)),
    noteCount: row._count.activity,
    updatedAt: new Date(Math.max(row.updatedAt.getTime(), ...row.activity.map((a) => a.createdAt.getTime()))).toISOString(),
    waitsOn: inOrder(blockers.filter((b) => b.status !== "DONE").map((b) => b.number)),
  };
}

export function toDetail(row: DetailRow): TicketDetail {
  return {
    ...toCard(row),
    description: row.description,
    revision: row.revision,
    updatedAt: new Date(Math.max(row.updatedAt.getTime(), ...row.activity.map((a) => (a.editedAt ?? a.createdAt).getTime()))).toISOString(),
    page: row.page ? { id: row.page.id, title: row.page.title, trashed: row.page.deletedAt !== null } : null,
    blocks: inOrder(row.linksFrom.filter((l) => l.kind === "BLOCKS").map((l) => l.to.number)),
    subTickets: row.children,
    notes: row.activity.filter((a) => a.kind === "NOTE").map(({ id, actor, actorName, text, createdAt, editedAt }) =>
      ({ id, actor, actorName, text, createdAt: createdAt.toISOString(), editedAt: editedAt?.toISOString() ?? null })),
    history: row.activity.filter((a) => a.kind === "HISTORY").map(({ id, actor, actorName, text, createdAt }) =>
      ({ id, actor, actorName, text, createdAt: createdAt.toISOString() })),
  };
}

async function checkPage(tx: Tx, userId: string, pageId: string | null | undefined): Promise<void> {
  if (pageId && !(await tx.page.findFirst({ where: { id: pageId, userId }, select: { id: true } }))) throw new RefusedError("Page not found");
}

/** An epic always has a color, and nothing else has one. */
export function colorFor(type: TicketType, number: number, wanted: string | null | undefined, stored: string | null): string | null {
  if (type === "EPIC") return wanted ?? stored ?? PROJECT_COLORS[(number - 1) % PROJECT_COLORS.length];
  if (wanted) throw new RefusedError("Only an epic has a color");
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const dateOf = (day: string | null) => (day ? new Date(`${day}T00:00:00.000Z`) : null);

let lastLogged = 0;
/** Lines of one change are written within a millisecond, and are read back by time, so each gets its own. */
export const logTime = () => new Date(lastLogged = Math.max(Date.now(), lastLogged + 1));

export const log = (tx: Tx, ticketId: string, actor: Actor, text: string, kind: "HISTORY" | "NOTE" = "HISTORY") =>
  tx.ticketActivity.create({ data: { ticketId, text, kind, createdAt: logTime(), actor: actor.kind, actorName: actor.kind === "ASSISTANT" ? actor.name : null } });

const textColumns = { title: true, leftOff: true, description: true, revision: true } satisfies Prisma.TicketSelect;
type StoredTexts = Prisma.TicketGetPayload<{ select: typeof textColumns }>;

// Always after the commit: Prisma reads relations side by side, which one transaction connection should not do.
const readDetail = async (userId: string, id: string, texts?: StoredTexts) =>
  toDetail({ ...await db.ticket.findUniqueOrThrow({ where: { id, userId }, include: detailInclude }), ...texts });

/** With a project id, a project that has the code now but is not that one is missing. An assistant cannot add to a parked project. */
export async function createTicket(userId: string, key: string, input: unknown, actor: Actor = OWNER, projectId?: string): Promise<TicketDetail> {
  const { blockedBy, relatesTo, parent, pageId, startDate, dueDate, color, status = "BACKLOG", type = "IDEA", showOnToday, ...fields } = ticketInputSchema.parse(input);
  const id = await db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key, projectId);
    if (actor.kind === "ASSISTANT" && project.parkedAt) throw new RefusedError("That project is parked");
    await checkPage(tx, userId, pageId);
    await tx.project.update({ where: { id: project.id, userId }, data: { nextNumber: { increment: 1 } } });
    const done = status === "DONE";
    const number = project.nextNumber;
    // It is not there yet when it is asked for.
    if ([parent, ...(blockedBy ?? []), ...(relatesTo ?? [])].includes(number)) throw new RefusedError(NO_TICKET);
    const { id } = await tx.ticket.create({
      data: {
        ...fields, pageId, userId, projectId: project.id, number, status, type,
        color: colorFor(type, number, color, null),
        position: await positionFor(tx, project.id, status, "top"),
        startDate: dateOf(startDate ?? null),
        dueDate: dateOf(dueDate ?? null),
        doneAt: done ? new Date() : null,
        showOnToday: done || type === "EPIC" ? false : showOnToday,
      },
      select: { id: true },
    });
    await applyLinks(tx, userId, { id, number, projectId: project.id }, type, { parent, blockedBy, relatesTo });
    await log(tx, id, actor, "Created");
    return id;
  });
  return readDetail(userId, id);
}

/** Every column of a project in order; Done is re-sorted by `sortColumn`. */
export async function listTickets(userId: string, key: string): Promise<TicketCard[]> {
  const project = await db.project.findFirst({ where: { userId, key }, select: { id: true } });
  if (!project) throw new ProjectNotFoundError();
  const rows = await db.ticket.findMany({
    where: { userId, projectId: project.id, deletedAt: null }, include: cardInclude, orderBy: TICKET_ORDER,
  });
  return rows.map(toCard);
}

const byRef = (userId: string, { key, number }: TicketRef, deleted = false) =>
  ({ userId, number, deletedAt: deleted ? { not: null } : null, project: { userId, key } });

export async function getTicket(userId: string, ref: TicketRef): Promise<TicketDetail> {
  const row = await db.ticket.findFirst({ where: byRef(userId, ref), include: detailInclude });
  if (!row) throw new TicketNotFoundError();
  return toDetail(row);
}

/**
 * Locks the ticket's project and reads the ticket. Every change to an existing ticket starts here.
 * A ticket that has the code now but another id is missing: a deleted project's code can be used again.
 */
async function lockTicket(tx: Tx, userId: string, ref: ExactTicket, deleted = false) {
  // A missing project is, to the caller, a missing ticket.
  await lockProject(tx, userId, ref.key).catch((error) => {
    throw error instanceof ProjectNotFoundError ? new TicketNotFoundError() : error;
  });
  const row = await tx.ticket.findFirst({ where: byRef(userId, ref, deleted) });
  if (row?.id !== ref.id) throw new TicketNotFoundError();
  return row;
}

export const moveSchema = z.object({
  status: statusSchema,
  place: z.union([z.literal("top"), z.object({ before: z.string() }), z.object({ after: z.string() })], { error: "That is not a place in a column" }).optional(),
  wontDo: z.boolean({ error: "Won't do must be true or false" }).optional(),
  fields: laneFieldsSchema.optional(),
}).refine((to) => !to.wontDo || to.status === "DONE", WONT_DO_MESSAGE);

type Row = Awaited<ReturnType<typeof lockTicket>>;

type Standing = Pick<Row, "status" | "wontDo" | "doneAt" | "showOnToday">;
/** Without `wontDo`, a ticket that stays in Done keeps it and any other loses it. Undo also gives the finish time it puts back. */
export function standingAfter(row: Standing, { status, doneAt, wontDo }: Pick<z.output<typeof moveSchema>, "status" | "wontDo"> & { doneAt?: string }): Standing {
  const done = status === "DONE";
  return {
    status, wontDo: done && (wontDo ?? row.wontDo), showOnToday: done ? false : row.showOnToday,
    doneAt: !done ? null : doneAt ? new Date(doneAt) : (row.doneAt ?? new Date()),
  };
}
export const sameStanding = (a: Standing, b: Standing) =>
  a.status === b.status && a.wontDo === b.wontDo && a.showOnToday === b.showOnToday && a.doneAt?.getTime() === b.doneAt?.getTime();

/** What the history says about a move, or null when neither the column nor Won't do changed. */
export function moveLine(before: Standing, after: Standing): string | null {
  if (after.wontDo && !before.wontDo) return "Closed as Won't do";
  if (after.status === before.status && after.wontDo === before.wontDo) return null;
  return `Moved to ${STATUSES.find((s) => s.value === after.status)!.label}`;
}

/** Without a place, a ticket changing column goes on top and one staying in its column does not move. */
async function applyMove(tx: Tx, userId: string, row: Row, to: z.output<typeof moveSchema>, actor: Actor): Promise<void> {
  const { status, place } = to;
  const position = row.status === status && place === undefined ? row.position : await positionFor(tx, row.projectId, status, place ?? "top", row.id);
  const after = standingAfter(row, to);
  // Writing nothing for a move that changes nothing keeps updatedAt, which picks the current ticket.
  if (position === row.position && sameStanding(row, after)) return;
  await tx.ticket.update({ where: { id: row.id, userId }, data: { ...after, position } });
  const line = moveLine(row, after);
  if (line) await log(tx, row.id, actor, line);
}

export async function moveTicket(
  userId: string, ref: ExactTicket, to: { status: TicketStatus; place?: Place; wontDo?: boolean; fields?: LaneFields }, actor: Actor = OWNER,
): Promise<{ ticket: TicketCard; was: WasChanged }> {
  const { fields, ...move } = moveSchema.parse(to);
  const was = await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    const now = async () => {
      const found = await tx.ticket.findUniqueOrThrow({ where: { id: row.id, userId }, include: { parent: { select: { number: true } } } });
      return { position: found.position, stored: storedOf(found, found.parent?.number ?? null) };
    };
    const before = await now();
    const column = await tx.ticket.findMany({ where: { projectId: row.projectId, status: row.status, deletedAt: null }, select: { id: true }, orderBy: TICKET_ORDER });
    await applyMove(tx, userId, row, move, actor);
    if (fields) await applyPatch(tx, userId, await tx.ticket.findUniqueOrThrow({ where: { id: row.id, userId } }), fields, ref.key, actor);
    const after = await now();
    return {
      id: row.id, number: row.number, before: before.stored, after: after.stored,
      moved: before.position !== after.position || before.stored.status !== after.stored.status, ...neighbours(column.map((t) => t.id), row.id),
    };
  });
  return { ticket: toCard(await db.ticket.findUniqueOrThrow({ where: { id: was.id, userId }, include: cardInclude })), was };
}

export const storedOf = (row: Omit<Stored, "dueDate" | "doneAt" | "parent"> & { dueDate: Date | null; doneAt: Date | null }, parent: number | null): Stored => ({
  type: row.type, status: row.status, wontDo: row.wontDo, priority: row.priority, size: row.size, labels: row.labels, dueDate: dayOf(row.dueDate),
  parent, color: row.color, showOnToday: row.showOnToday, doneAt: row.doneAt?.toISOString() ?? null,
});
export const neighbours = (column: string[], id: string) => {
  const at = column.indexOf(id);
  return { above: column[at - 1] ?? null, below: column[at + 1] ?? null };
};

/** Open tickets, not epics, of unparked projects that are marked for Today, due or overdue: dated ones first, then by project, column and place. */
export async function listTodayTickets(userId: string, now: Date = new Date()): Promise<TicketCard[]> {
  const preference = await db.preference.findUnique({ where: { userId }, select: { timeZone: true } });
  const today = toDbDate(todayIn(preference?.timeZone ?? "UTC", now));
  // Positions count within a column. The enum runs Backlog, Next, Doing, so descending puts Doing first.
  const rows = await db.ticket.findMany({
    where: {
      userId, deletedAt: null, status: { not: "DONE" }, type: { not: "EPIC" }, project: { userId, parkedAt: null },
      OR: [{ showOnToday: true }, { dueDate: { lte: today } }],
    },
    include: cardInclude,
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { project: { createdAt: "asc" } }, { projectId: "asc" }, { status: "desc" }, ...TICKET_ORDER],
  });
  return rows.map(toCard);
}

/** The tickets being worked on now, not epics, across unparked projects: by project, then as on the board. */
export async function listDoingTickets(userId: string): Promise<TicketCard[]> {
  const rows = await db.ticket.findMany({
    where: { userId, deletedAt: null, status: "DOING", type: { not: "EPIC" }, project: { userId, parkedAt: null } },
    include: cardInclude,
    orderBy: [{ project: { createdAt: "asc" } }, { projectId: "asc" }, ...TICKET_ORDER],
  });
  return rows.map(toCard);
}

/** What a ticket was before it was checked off. `after` is the ticket just above it in its column, or null when it was first. */
export type BeforeDone = { status: TicketStatus; showOnToday: boolean; after: string | null };

export async function completeTicket(userId: string, ref: ExactTicket): Promise<BeforeDone> {
  return db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    const column = await tx.ticket.findMany({
      where: { userId, projectId: row.projectId, status: row.status, deletedAt: null }, select: { id: true }, orderBy: TICKET_ORDER,
    });
    const after = column[column.findIndex((t) => t.id === row.id) - 1]?.id ?? null;
    await applyMove(tx, userId, row, { status: "DONE" }, OWNER);
    return { status: row.status, showOnToday: row.showOnToday, after };
  });
}

/** Puts a checked-off ticket back. One that is no longer Done has been changed since, and is left alone. */
export async function undoComplete(userId: string, ref: ExactTicket, before: BeforeDone): Promise<void> {
  const move = moveSchema.parse({ status: before.status, place: before.after === null ? "top" : { after: before.after } });
  const showOnToday = z.boolean().parse(before.showOnToday);
  await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    // The move writes the Today setting of the row it is given.
    if (row.status === "DONE") await applyMove(tx, userId, { ...row, showOnToday }, move, OWNER);
  });
}

/**
 * Runs one change on a locked ticket and gives back the ticket. Its texts and revision are read before the lock goes: a
 * later change's would pass for what this one stored, and the next save over them would undo that change unnoticed.
 */
export async function change<T>(userId: string, ref: ExactTicket, work: (tx: Tx, row: Row) => Promise<T>) {
  const { id, result, texts } = await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    const result = await work(tx, row);
    return { id: row.id, result, texts: await tx.ticket.findUniqueOrThrow({ where: { id: row.id, userId }, select: textColumns }) };
  });
  return { ticket: await readDetail(userId, id, texts), result };
}

type TrackedRow = Pick<Row, "type" | "priority" | "size" | "labels" | "startDate" | "dueDate" | "shipsIn" | "environment" | "branch" | "prUrl" | "issueUrl" | "linkUrl">;
const tracked = async (tx: Tx, id: string, row: TrackedRow): Promise<Tracked> =>
  ({ ...row, startDate: dayOf(row.startDate), dueDate: dayOf(row.dueDate), ...await readLinks(tx, id) });

async function applyPatch(tx: Tx, userId: string, row: Row, patch: unknown, key: string, actor: Actor): Promise<void> {
  const { pageId, parent, blockedBy, relatesTo, startDate, dueDate, showOnToday, color, ...fields } = ticketPatchSchema.parse(patch);
  const type = fields.type ?? row.type;
  const dates = { startDate: startDate === undefined ? dayOf(row.startDate) : startDate, dueDate: dueDate === undefined ? dayOf(row.dueDate) : dueDate };
  if (!datesInOrder(dates)) throw new RefusedError(DATES_MESSAGE);
  await checkPage(tx, userId, pageId);
  const before = await tracked(tx, row.id, row);
  await applyLinks(tx, userId, row, type, { parent, blockedBy, relatesTo });
  const stored = await tx.ticket.update({
    where: { id: row.id, userId },
    data: {
      ...fields, pageId,
      color: colorFor(type, row.number, color, row.color),
      startDate: dateOf(dates.startDate),
      dueDate: dateOf(dates.dueDate),
      showOnToday: row.status === "DONE" || type === "EPIC" ? false : showOnToday,
    },
  });
  for (const line of historyOf(key, before, await tracked(tx, row.id, stored))) await log(tx, row.id, actor, line);
}

/** False when the text was typed over an older revision. Text that is already stored counts as saved. */
async function applyDescription(tx: Tx, userId: string, row: Row, input: unknown): Promise<boolean> {
  const { text, baseRevision } = descriptionSaveSchema.parse(input);
  if (text === row.description) return true;
  if (baseRevision !== row.revision) return false;
  await writeDescription(tx, userId, row.id, text);
  return true;
}

const writeDescription = (tx: Tx, userId: string, id: string, description: string) =>
  tx.ticket.update({ where: { id, userId }, data: { description, revision: { increment: 1 } } });

const blankTitleSchema = z.object({ field: z.literal("title"), text: z.string().trim().length(0) });

/** False when the value being replaced is no longer the stored one. */
async function applyShortText(tx: Tx, userId: string, row: Row, input: unknown): Promise<boolean> {
  if (blankTitleSchema.safeParse(input).success) throw new RefusedError("Invalid title");
  const { field, text, previous } = shortTextSaveSchema.parse(input);
  if (text === row[field]) return true;
  if (previous !== row[field]) return false;
  await tx.ticket.update({ where: { id: row.id, userId }, data: { [field]: text } });
  return true;
}

async function applyStep(tx: Tx, userId: string, row: Row, text: string, done: boolean): Promise<void> {
  const description = setStepByText(row.description, text, done);
  if (description !== row.description) await writeDescription(tx, userId, row.id, description);
}

export async function patchTicket(userId: string, ref: ExactTicket, patch: unknown, actor: Actor = OWNER): Promise<TicketDetail> {
  return (await change(userId, ref, (tx, row) => applyPatch(tx, userId, row, patch, ref.key, actor))).ticket;
}

export type TextReply = { ok: true; ticket: TicketDetail } | { ok: false; latest: TicketDetail };

const reply = ({ ticket, result }: { ticket: TicketDetail; result: boolean }): TextReply =>
  (result ? { ok: true, ticket } : { ok: false, latest: ticket });

export async function saveDescription(userId: string, ref: ExactTicket, input: { text: string; baseRevision: number }): Promise<TextReply> {
  return reply(await change(userId, ref, (tx, row) => applyDescription(tx, userId, row, input)));
}

export async function saveShortText(
  userId: string, ref: ExactTicket, input: { field: "title" | "leftOff"; text: string; previous: string },
): Promise<TextReply> {
  return reply(await change(userId, ref, (tx, row) => applyShortText(tx, userId, row, input)));
}

export async function setTicketStep(userId: string, ref: ExactTicket, text: string, done: boolean): Promise<TicketDetail> {
  return (await change(userId, ref, (tx, row) => applyStep(tx, userId, row, text, done))).ticket;
}

export type TicketChange = {
  title?: { text: string; previous: string };
  leftOff?: { text: string; previous: string };
  description?: { text: string; baseRevision: number };
  status?: TicketStatus;
  /** Only with Done: as the status sent along, or the one the ticket has. */
  wontDo?: boolean;
  patch?: unknown;
};

/** Makes several changes to one ticket, or none of them when any is stale or refused. */
export async function updateTicketAtOnce(userId: string, ref: ExactTicket, changes: TicketChange, actor: Actor): Promise<TicketDetail> {
  const { title, leftOff, description, status, wontDo, patch } = changes;
  return (await change(userId, ref, async (tx, locked) => {
    // Each part decides from the row it is given, so it gets the row as the part before left it.
    const now = () => tx.ticket.findUniqueOrThrow({ where: { id: locked.id, userId } });
    // The status goes before the fields, because it decides whether the ticket can be on Today.
    if (status !== undefined || wontDo !== undefined) {
      await applyMove(tx, userId, locked, moveSchema.parse({ status: status ?? locked.status, wontDo }), actor);
    }
    if (patch !== undefined) await applyPatch(tx, userId, await now(), patch, ref.key, actor);
    const saved = (title === undefined || await applyShortText(tx, userId, await now(), { field: "title", ...title }))
      && (leftOff === undefined || await applyShortText(tx, userId, await now(), { field: "leftOff", ...leftOff }))
      && (description === undefined || await applyDescription(tx, userId, await now(), description));
    // Throwing undoes the parts already written.
    if (!saved) throw new RefusedError("This ticket changed since you read it. Read it again with get_ticket.");
  })).ticket;
}

/** Hides the ticket so that it can be restored, and drops the person's tickets whose time to be restored has passed. */
export async function deleteTicket(userId: string, ref: ExactTicket, now: Date = new Date()): Promise<void> {
  await db.$transaction(async (tx) => {
    const { id } = await lockTicket(tx, userId, ref);
    await tx.ticket.update({ where: { id, userId }, data: { deletedAt: now } });
  });
  await dropOldDeleted(userId, now);
}

/** After the commit of a delete, so that no project stays locked while rows of other projects go. */
export async function dropOldDeleted(userId: string, now: Date): Promise<void> {
  try {
    await db.ticket.deleteMany({ where: { userId, deletedAt: { lt: new Date(now.getTime() - TICKET_LIMITS.deletedDays * DAY_MS) } } });
  } catch (error) {
    // The ticket itself is deleted, and the next delete cleans up again.
    console.error("[tickets] clean-up failed", error instanceof Error ? error.name : typeof error);
  }
}

/** Comes back with the status, position, links and Today setting it had, except a parent that no longer fits. */
export async function restoreTicket(userId: string, ref: ExactTicket): Promise<TicketDetail> {
  const id = await db.$transaction(async (tx) => {
    const { id } = await lockTicket(tx, userId, ref, true);
    await tx.ticket.update({ where: { id, userId }, data: { deletedAt: null } });
    await mendParents(tx, userId, id);
    return id;
  });
  return readDetail(userId, id);
}

/**
 * Tickets whose title, description, labels or branch hold the text, or whose ref or GitHub issue (#185) it is: that one first, then the latest changed.
 * Parked projects are searched too.
 */
export async function findTickets(userId: string, q: string, key?: string, status?: TicketStatus): Promise<TicketCard[]> {
  const text = q.trim();
  // Postgres text cannot hold NUL, so nothing stored can match it.
  if (!text || hasNul(text) || (key !== undefined && hasNul(key))) return [];
  const ref = parseRef(text);
  const issue = /^#([1-9]\d{0,9})$/.exec(text)?.[1];
  const isNamed = ref ? Prisma.sql`(p."key" = ${ref.key} AND t."number" = ${ref.number})`
    : issue ? Prisma.sql`COALESCE(t."issueUrl" ~ ${`/issues/${issue}([/?#]|$)`}, FALSE)` : null;
  // strpos, not LIKE, so that % and _ are ordinary characters.
  const holds = (column: Prisma.Sql) => Prisma.sql`strpos(lower(${column}), lower(${text})) > 0`;
  const found = await db.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "Ticket" t JOIN "Project" p ON p."id" = t."projectId"
    WHERE t."userId" = ${userId} AND p."userId" = ${userId} AND t."deletedAt" IS NULL
      ${key === undefined ? Prisma.empty : Prisma.sql`AND p."key" = ${key}`}
      ${status === undefined ? Prisma.empty : Prisma.sql`AND t."status" = ${status}::"TicketStatus"`}
      AND (${isNamed ?? Prisma.sql`FALSE`}
        OR ${holds(Prisma.sql`t."title"`)} OR ${holds(Prisma.sql`t."description"`)} OR ${holds(Prisma.sql`t."branch"`)}
        OR EXISTS (SELECT 1 FROM unnest(t."labels") AS label WHERE ${holds(Prisma.sql`label`)}))
    ORDER BY ${isNamed ? Prisma.sql`${isNamed} DESC,` : Prisma.empty} t."updatedAt" DESC, t."id"
    LIMIT 50`;
  const cards = await db.ticket.findMany({ where: { userId, id: { in: found.map((f) => f.id) } }, include: cardInclude });
  const byId = new Map(cards.map((card) => [card.id, card]));
  return found.flatMap(({ id }) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
}
