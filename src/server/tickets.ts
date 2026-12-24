import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { toDbDate, todayIn } from "@/lib/fern/dates";
import { RefusedError } from "@/lib/fern/refused";
import { countSteps, setStepByText } from "@/lib/fern/ticket-markdown";
import {
  descriptionSaveSchema, noteSchema, parseRef, shortTextSaveSchema, STATUSES, statusSchema, TICKET_LIMITS, ticketInputSchema,
  ticketPatchSchema,
  type ExactTicket, type Place, type TicketCard, type TicketDetail, type TicketRef, type TicketStatus,
} from "@/lib/fern/tickets";
import { hasNul } from "@/lib/fern/vault";
import { lockProject, positionFor, ProjectNotFoundError, TICKET_ORDER, type Tx } from "./ticket-order";

export class TicketNotFoundError extends Error {
  constructor() { super("Ticket not found"); }
}
export type Actor = { kind: "OWNER" } | { kind: "ASSISTANT"; name: string | null };

const OWNER: Actor = { kind: "OWNER" };

const cardInclude = {
  project: { select: { key: true } },
  blockedBy: { select: { number: true, status: true, deletedAt: true } },
} satisfies Prisma.TicketInclude;
const detailInclude = {
  ...cardInclude,
  page: { select: { id: true, title: true, deletedAt: true } },
  activity: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.TicketInclude;
type CardRow = Prisma.TicketGetPayload<{ include: typeof cardInclude }>;
type DetailRow = Prisma.TicketGetPayload<{ include: typeof detailInclude }>;

function toCard(row: CardRow): TicketCard {
  const blocker = row.blockedBy && !row.blockedBy.deletedAt ? row.blockedBy : null;
  return {
    id: row.id, key: row.project.key, number: row.number, title: row.title, status: row.status, type: row.type, leftOff: row.leftOff,
    priority: row.priority, prUrl: row.prUrl, branch: row.branch, dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
    size: row.size, labels: row.labels, blockedBy: blocker?.number ?? null, shipsIn: row.shipsIn, environment: row.environment,
    pageId: row.pageId, linkUrl: row.linkUrl, showOnToday: row.showOnToday, doneAt: row.doneAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), steps: countSteps(row.description),
    waitsOn: blocker && blocker.status !== "DONE" ? blocker.number : null,
  };
}

function toDetail(row: DetailRow): TicketDetail {
  return {
    ...toCard(row),
    description: row.description,
    revision: row.revision,
    page: row.page ? { id: row.page.id, title: row.page.title, trashed: row.page.deletedAt !== null } : null,
    activity: row.activity.map(({ id, actor, actorName, text, createdAt }) => ({ id, actor, actorName, text, createdAt: createdAt.toISOString() })),
  };
}

/**
 * Checks that the page and blocker a ticket points at are the person's own, and gives back the columns to write.
 * A field left out stays out. This does not look for blocking loops.
 */
export async function resolveLinks(
  tx: Tx, userId: string, projectId: string, links: { pageId?: string | null; blockedBy?: number | null },
): Promise<{ pageId?: string | null; blockedById?: string | null }> {
  const { pageId, blockedBy } = links;
  if (pageId && !(await tx.page.findFirst({ where: { id: pageId, userId }, select: { id: true } }))) throw new RefusedError("Page not found");
  let blockedById: string | null | undefined = blockedBy === null ? null : undefined;
  if (blockedBy) {
    const blocker = await tx.ticket.findFirst({ where: { projectId, userId, number: blockedBy, deletedAt: null }, select: { id: true } });
    if (!blocker) throw new RefusedError("No ticket with that number in this project");
    blockedById = blocker.id;
  }
  return { pageId, blockedById };
}

const DAY_MS = 24 * 60 * 60 * 1000;

const dateOf = (day: string | null) => (day ? new Date(`${day}T00:00:00.000Z`) : null);

const log = (tx: Tx, ticketId: string, actor: Actor, text: string) =>
  tx.ticketActivity.create({ data: { ticketId, text, actor: actor.kind, actorName: actor.kind === "ASSISTANT" ? actor.name : null } });

const textColumns = { title: true, leftOff: true, description: true, revision: true } satisfies Prisma.TicketSelect;
type StoredTexts = Prisma.TicketGetPayload<{ select: typeof textColumns }>;

// Always after the commit: Prisma reads relations side by side, which one transaction connection should not do.
const readDetail = async (userId: string, id: string, texts?: StoredTexts) =>
  toDetail({ ...await db.ticket.findUniqueOrThrow({ where: { id, userId }, include: detailInclude }), ...texts });

/** With a project id, a project that has the code now but is not that one is missing. An assistant cannot add to a parked project. */
export async function createTicket(userId: string, key: string, input: unknown, actor: Actor = OWNER, projectId?: string): Promise<TicketDetail> {
  const { blockedBy, pageId, dueDate, status = "BACKLOG", showOnToday, ...fields } = ticketInputSchema.parse(input);
  const id = await db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key, projectId);
    if (actor.kind === "ASSISTANT" && project.parkedAt) throw new RefusedError("That project is parked");
    const links = await resolveLinks(tx, userId, project.id, { pageId, blockedBy });
    await tx.project.update({ where: { id: project.id, userId }, data: { nextNumber: { increment: 1 } } });
    const done = status === "DONE";
    const { id } = await tx.ticket.create({
      data: {
        ...fields, ...links, userId, projectId: project.id, number: project.nextNumber, status,
        position: await positionFor(tx, project.id, status, "top"),
        dueDate: dateOf(dueDate ?? null),
        doneAt: done ? new Date() : null,
        showOnToday: done ? false : showOnToday,
      },
      select: { id: true },
    });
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
  doneAt: z.iso.datetime({ error: "That is not a finish time", abort: true }).optional(),
}).refine((to) => to.doneAt === undefined || to.status === "DONE", "Only a ticket moved to Done has a finish time")
  // The minute allows for clocks that differ.
  .refine((to) => to.doneAt === undefined || Date.parse(to.doneAt) <= Date.now() + 60_000, "A finish time cannot be in the future");

type Row = Awaited<ReturnType<typeof lockTicket>>;

/**
 * Without a place, a ticket changing column goes on top and one staying in its column does not move.
 * `doneAt` is for undoing a move out of Done, so that the ticket gets its earlier finish time back.
 */
async function applyMove(tx: Tx, userId: string, row: Row, { status, place, doneAt }: z.output<typeof moveSchema>, actor: Actor): Promise<void> {
  const changed = row.status !== status;
  const position = !changed && place === undefined ? row.position : await positionFor(tx, row.projectId, status, place ?? "top", row.id);
  const done = status === "DONE";
  const finished = !done ? null : doneAt ? new Date(doneAt) : (row.doneAt ?? new Date());
  // Writing nothing for a move that changes nothing keeps updatedAt, which picks the current ticket.
  if (!changed && position === row.position && !(done && row.showOnToday) && finished?.getTime() === row.doneAt?.getTime()) return;
  await tx.ticket.update({
    where: { id: row.id, userId },
    data: { status, position, doneAt: finished, showOnToday: done ? false : row.showOnToday },
  });
  if (changed) await log(tx, row.id, actor, `Moved to ${STATUSES.find((s) => s.value === status)!.label}`);
}

export async function moveTicket(
  userId: string, ref: ExactTicket, to: { status: TicketStatus; place?: Place; doneAt?: string }, actor: Actor = OWNER,
): Promise<TicketCard> {
  const move = moveSchema.parse(to);
  const id = await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    await applyMove(tx, userId, row, move, actor);
    return row.id;
  });
  return toCard(await db.ticket.findUniqueOrThrow({ where: { id, userId }, include: cardInclude }));
}

/** Open tickets of unparked projects that are marked for Today, due or overdue: dated ones first, then by project, column and place. */
export async function listTodayTickets(userId: string, now: Date = new Date()): Promise<TicketCard[]> {
  const preference = await db.preference.findUnique({ where: { userId }, select: { timeZone: true } });
  const today = toDbDate(todayIn(preference?.timeZone ?? "UTC", now));
  // Positions count within a column. The enum runs Backlog, Next, Doing, so descending puts Doing first.
  const rows = await db.ticket.findMany({
    where: {
      userId, deletedAt: null, status: { not: "DONE" }, project: { userId, parkedAt: null },
      OR: [{ showOnToday: true }, { dueDate: { lte: today } }],
    },
    include: cardInclude,
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { project: { createdAt: "asc" } }, { projectId: "asc" }, { status: "desc" }, ...TICKET_ORDER],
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
async function change<T>(userId: string, ref: ExactTicket, work: (tx: Tx, row: Row) => Promise<T>) {
  const { id, result, texts } = await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    const result = await work(tx, row);
    return { id: row.id, result, texts: await tx.ticket.findUniqueOrThrow({ where: { id: row.id, userId }, select: textColumns }) };
  });
  return { ticket: await readDetail(userId, id, texts), result };
}

/** Refuses a blocker that already waits on the ticket. Deleted tickets count, because restoring one would close the loop. */
async function refuseLoop(tx: Tx, userId: string, projectId: string, ticketId: string, blockedById: string): Promise<void> {
  const links = await tx.ticket.findMany({ where: { userId, projectId }, select: { id: true, blockedById: true } });
  const next = new Map(links.map((link) => [link.id, link.blockedById]));
  const seen = new Set<string>();
  for (let id: string | null | undefined = blockedById; id && !seen.has(id); id = next.get(id)) {
    if (id === ticketId) throw new RefusedError("That would make the tickets block each other");
    seen.add(id);
  }
}

async function applyPatch(tx: Tx, userId: string, row: Row, patch: unknown): Promise<void> {
  const { pageId, blockedBy, dueDate, showOnToday, ...fields } = ticketPatchSchema.parse(patch);
  const links = await resolveLinks(tx, userId, row.projectId, { pageId, blockedBy });
  if (links.blockedById) await refuseLoop(tx, userId, row.projectId, row.id, links.blockedById);
  await tx.ticket.update({
    where: { id: row.id, userId },
    data: {
      ...fields, ...links,
      dueDate: dueDate === undefined ? undefined : dateOf(dueDate),
      showOnToday: row.status === "DONE" ? false : showOnToday,
    },
  });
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

export async function patchTicket(userId: string, ref: ExactTicket, patch: unknown): Promise<TicketDetail> {
  return (await change(userId, ref, (tx, row) => applyPatch(tx, userId, row, patch))).ticket;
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

export async function addTicketNote(userId: string, ref: ExactTicket, text: string, actor: Actor): Promise<TicketDetail> {
  const note = noteSchema.parse(text);
  return (await change(userId, ref, async (tx, row) => { await log(tx, row.id, actor, note); })).ticket;
}

export type TicketChange = {
  title?: { text: string; previous: string };
  leftOff?: { text: string; previous: string };
  description?: { text: string; baseRevision: number };
  status?: TicketStatus;
  patch?: unknown;
};

/** Makes several changes to one ticket, or none of them when any is stale or refused. */
export async function updateTicketAtOnce(userId: string, ref: ExactTicket, changes: TicketChange, actor: Actor): Promise<TicketDetail> {
  const { title, leftOff, description, status, patch } = changes;
  return (await change(userId, ref, async (tx, locked) => {
    // Each part decides from the row it is given, so it gets the row as the part before left it.
    const now = () => tx.ticket.findUniqueOrThrow({ where: { id: locked.id, userId } });
    // The status goes before the fields, because it decides whether the ticket can be on Today.
    if (status !== undefined) await applyMove(tx, userId, locked, moveSchema.parse({ status }), actor);
    if (patch !== undefined) await applyPatch(tx, userId, await now(), patch);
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
  // After the commit, so that no project stays locked while rows of other projects go.
  try {
    await db.ticket.deleteMany({ where: { userId, deletedAt: { lt: new Date(now.getTime() - TICKET_LIMITS.deletedDays * DAY_MS) } } });
  } catch (error) {
    // The ticket itself is deleted, and the next delete cleans up again.
    console.error("[tickets] clean-up failed", error instanceof Error ? error.name : typeof error);
  }
}

/** Comes back with the status, position and Today setting it had. */
export async function restoreTicket(userId: string, ref: ExactTicket): Promise<TicketDetail> {
  const id = await db.$transaction(async (tx) => {
    const { id } = await lockTicket(tx, userId, ref, true);
    await tx.ticket.update({ where: { id, userId }, data: { deletedAt: null } });
    return id;
  });
  return readDetail(userId, id);
}

/**
 * Tickets whose title, description, labels or branch hold the text, or whose ref it is: that one first, then the latest changed.
 * Parked projects are searched too.
 */
export async function findTickets(userId: string, q: string, key?: string, status?: TicketStatus): Promise<TicketCard[]> {
  const text = q.trim();
  // Postgres text cannot hold NUL, so nothing stored can match it.
  if (!text || hasNul(text) || (key !== undefined && hasNul(key))) return [];
  const ref = parseRef(text);
  const isRef = ref ? Prisma.sql`(p."key" = ${ref.key} AND t."number" = ${ref.number})` : Prisma.sql`FALSE`;
  // strpos, not LIKE, so that % and _ are ordinary characters.
  const holds = (column: Prisma.Sql) => Prisma.sql`strpos(lower(${column}), lower(${text})) > 0`;
  const found = await db.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "Ticket" t JOIN "Project" p ON p."id" = t."projectId"
    WHERE t."userId" = ${userId} AND p."userId" = ${userId} AND t."deletedAt" IS NULL
      ${key === undefined ? Prisma.empty : Prisma.sql`AND p."key" = ${key}`}
      ${status === undefined ? Prisma.empty : Prisma.sql`AND t."status" = ${status}::"TicketStatus"`}
      AND (${isRef}
        OR ${holds(Prisma.sql`t."title"`)} OR ${holds(Prisma.sql`t."description"`)} OR ${holds(Prisma.sql`t."branch"`)}
        OR EXISTS (SELECT 1 FROM unnest(t."labels") AS label WHERE ${holds(Prisma.sql`label`)}))
    ORDER BY ${ref ? Prisma.sql`${isRef} DESC,` : Prisma.empty} t."updatedAt" DESC, t."id"
    LIMIT 50`;
  const cards = await db.ticket.findMany({ where: { userId, id: { in: found.map((f) => f.id) } }, include: cardInclude });
  const byId = new Map(cards.map((card) => [card.id, card]));
  return found.flatMap(({ id }) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
}
