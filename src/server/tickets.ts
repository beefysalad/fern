import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { countSteps } from "@/lib/fern/ticket-markdown";
import {
  STATUSES, ticketInputSchema,
  type Place, type TicketCard, type TicketDetail, type TicketRef, type TicketStatus,
} from "@/lib/fern/tickets";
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
  if (pageId && !(await tx.page.findFirst({ where: { id: pageId, userId }, select: { id: true } }))) throw new Error("Page not found");
  let blockedById: string | null | undefined = blockedBy === null ? null : undefined;
  if (blockedBy) {
    const blocker = await tx.ticket.findFirst({ where: { projectId, userId, number: blockedBy, deletedAt: null }, select: { id: true } });
    if (!blocker) throw new Error("No ticket with that number in this project");
    blockedById = blocker.id;
  }
  return { pageId, blockedById };
}

const log = (tx: Tx, ticketId: string, actor: Actor, text: string) =>
  tx.ticketActivity.create({ data: { ticketId, text, actor: actor.kind, actorName: actor.kind === "ASSISTANT" ? actor.name : null } });

export async function createTicket(userId: string, key: string, input: unknown, actor: Actor = OWNER): Promise<TicketDetail> {
  const { blockedBy, pageId, dueDate, status = "BACKLOG", showOnToday, ...fields } = ticketInputSchema.parse(input);
  const id = await db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key);
    const links = await resolveLinks(tx, userId, project.id, { pageId, blockedBy });
    await tx.project.update({ where: { id: project.id, userId }, data: { nextNumber: { increment: 1 } } });
    const done = status === "DONE";
    const { id } = await tx.ticket.create({
      data: {
        ...fields, ...links, userId, projectId: project.id, number: project.nextNumber, status,
        position: await positionFor(tx, project.id, status, "top"),
        dueDate: dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null,
        doneAt: done ? new Date() : null,
        showOnToday: done ? false : showOnToday,
      },
      select: { id: true },
    });
    await log(tx, id, actor, "Created");
    return id;
  });
  // Read after the commit: Prisma reads relations side by side, which one transaction connection should not do.
  return toDetail(await db.ticket.findUniqueOrThrow({ where: { id, userId }, include: detailInclude }));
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

const byRef = (userId: string, { key, number }: TicketRef) => ({ userId, number, deletedAt: null, project: { userId, key } });

export async function getTicket(userId: string, ref: TicketRef): Promise<TicketDetail> {
  const row = await db.ticket.findFirst({ where: byRef(userId, ref), include: detailInclude });
  if (!row) throw new TicketNotFoundError();
  return toDetail(row);
}

/** Locks the ticket's project and reads the ticket. Every change to an existing ticket starts here. */
async function lockTicket(tx: Tx, userId: string, ref: TicketRef) {
  // A missing project is, to the caller, a missing ticket.
  await lockProject(tx, userId, ref.key).catch((error) => {
    throw error instanceof ProjectNotFoundError ? new TicketNotFoundError() : error;
  });
  const row = await tx.ticket.findFirst({ where: byRef(userId, ref) });
  if (!row) throw new TicketNotFoundError();
  return row;
}

const moveSchema = z.object({
  status: z.enum(["BACKLOG", "NEXT", "DOING", "DONE"], { error: "Status must be Backlog, Next, Doing or Done" }),
  place: z.union([z.literal("top"), z.object({ before: z.string() }), z.object({ after: z.string() })], { error: "That is not a place in a column" }).optional(),
});

/** Without a place, a ticket changing column goes on top and one staying in its column does not move. */
export async function moveTicket(
  userId: string, ref: TicketRef, to: { status: TicketStatus; place?: Place }, actor: Actor = OWNER,
): Promise<TicketCard> {
  const { status, place } = moveSchema.parse(to);
  const id = await db.$transaction(async (tx) => {
    const row = await lockTicket(tx, userId, ref);
    const changed = row.status !== status;
    const position = !changed && place === undefined ? row.position : await positionFor(tx, row.projectId, status, place ?? "top", row.id);
    const done = status === "DONE";
    // Writing nothing for a move that changes nothing keeps updatedAt, which picks the current ticket.
    if (!changed && position === row.position && !(done && row.showOnToday)) return row.id;
    await tx.ticket.update({
      where: { id: row.id, userId },
      data: { status, position, doneAt: done ? (row.doneAt ?? new Date()) : null, showOnToday: done ? false : row.showOnToday },
    });
    if (changed) await log(tx, row.id, actor, `Moved to ${STATUSES.find((s) => s.value === status)!.label}`);
    return row.id;
  });
  return toCard(await db.ticket.findUniqueOrThrow({ where: { id, userId }, include: cardInclude }));
}
