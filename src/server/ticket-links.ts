import "server-only";
import { RefusedError } from "@/lib/fern/refused";
import { parentRefusal, type ParentTo } from "@/lib/fern/ticket-parent";
import { LINKS_MESSAGE, TICKET_LIMITS, type TicketType } from "@/lib/fern/tickets";
import type { Tx } from "./ticket-order";

// Everything here runs inside the project's lock, one query after another: a transaction has one connection.
// A link to a deleted ticket is kept but not shown, so that restoring the ticket brings it back.

export const NO_TICKET = "No ticket with that number in this project";
export type LinkPatch = { parent?: number | null; blockedBy?: number[]; relatesTo?: number[] };
type Ticket = { id: string; number: number; projectId: string };
type Links = { parent: number | null; blockedBy: number[]; relatesTo: number[] };

type LinkRow = { linkId: string; kind: "BLOCKS" | "RELATES"; toThis: boolean; id: string; number: number };

/** The links of a ticket whose other end is not deleted, by that ticket's number. */
const linkRows = (tx: Tx, ticketId: string) => tx.$queryRaw<LinkRow[]>`
  SELECT l."id" AS "linkId", l."kind"::text AS "kind", (l."toId" = ${ticketId}) AS "toThis", o."id", o."number"
  FROM "TicketLink" l JOIN "Ticket" o ON o."id" = CASE WHEN l."toId" = ${ticketId} THEN l."fromId" ELSE l."toId" END
  WHERE (l."toId" = ${ticketId} OR l."fromId" = ${ticketId}) AND o."deletedAt" IS NULL
  ORDER BY o."number"`;

const isBlocker = (row: LinkRow) => row.kind === "BLOCKS" && row.toThis;
const isRelated = (row: LinkRow) => row.kind === "RELATES";

export async function readLinks(tx: Tx, ticketId: string): Promise<Links> {
  const rows = await linkRows(tx, ticketId);
  const [parent] = await tx.$queryRaw<{ number: number }[]>`
    SELECT p."number" FROM "Ticket" t JOIN "Ticket" p ON p."id" = t."parentId" WHERE t."id" = ${ticketId} AND p."deletedAt" IS NULL`;
  return { parent: parent?.number ?? null, blockedBy: rows.filter(isBlocker).map((r) => r.number), relatesTo: rows.filter(isRelated).map((r) => r.number) };
}

const hasChildren = async (tx: Tx, ticketId: string) => (await tx.ticket.count({ where: { parentId: ticketId, deletedAt: null } })) > 0;

async function asParent(tx: Tx, parent: { number: number; type: TicketType; parentId: string | null }): Promise<ParentTo> {
  const above = parent.parentId && (await tx.ticket.findFirst({ where: { id: parent.parentId, deletedAt: null }, select: { type: true } }));
  return { number: parent.number, type: parent.type, parentType: above ? above.type : null };
}

/** The live tickets with these numbers, or a refusal when one is not there. */
async function find(tx: Tx, userId: string, projectId: string, numbers: number[]) {
  const found = await tx.ticket.findMany({
    where: { userId, projectId, number: { in: numbers }, deletedAt: null }, select: { id: true, number: true, type: true, parentId: true },
  });
  if (found.length !== numbers.length) throw new RefusedError(NO_TICKET);
  return found;
}

/** Refuses a blocker that already waits on the ticket. Deleted tickets count, because restoring one would close the loop. */
async function refuseLoop(tx: Tx, projectId: string, ticketId: string, blockerIds: string[]): Promise<void> {
  const links = await tx.ticketLink.findMany({ where: { kind: "BLOCKS", from: { projectId } }, select: { fromId: true, toId: true } });
  const blockersOf = new Map<string, string[]>();
  for (const { fromId, toId } of links) blockersOf.set(toId, [...(blockersOf.get(toId) ?? []), fromId]);
  const seen = new Set<string>();
  const next = [...blockerIds];
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (id === ticketId) throw new RefusedError("That would make the tickets block each other");
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(...(blockersOf.get(id) ?? []));
  }
}

/**
 * Checks and writes a ticket's links. The ticket is stored already, with the type it is to have when it is new;
 * `type` is that type, and one that differs from the stored type is checked against its parent and tickets too.
 */
export async function applyLinks(tx: Tx, userId: string, ticket: Ticket, type: TicketType, patch: LinkPatch): Promise<void> {
  const { id, number, projectId } = ticket;
  const current = await tx.ticket.findUniqueOrThrow({ where: { id, userId }, select: { type: true, parent: { select: { deletedAt: true } } } });
  if (current.type === "EPIC" && type !== "EPIC" && await hasChildren(tx, id)) throw new RefusedError("Move its tickets out of this epic first");
  if (type === "EPIC" && patch.parent === undefined && current.parent && !current.parent.deletedAt) throw new RefusedError("Remove its parent first");

  if (patch.parent === null) await tx.ticket.update({ where: { id, userId }, data: { parentId: null } });
  else if (patch.parent !== undefined) {
    const [parent] = await find(tx, userId, projectId, [patch.parent]);
    const refusal = parentRefusal({ number, type, hasChildren: await hasChildren(tx, id) }, await asParent(tx, parent));
    if (refusal) throw new RefusedError(refusal);
    await tx.ticket.update({ where: { id, userId }, data: { parentId: parent.id } });
  }

  if (patch.blockedBy === undefined && patch.relatesTo === undefined) return;
  const rows = await linkRows(tx, id);
  const touched = new Set<string>();
  /** Makes one kind of link match `wanted`. Gives back the ids that are new. */
  const match = async (wanted: number[] | undefined, is: (row: LinkRow) => boolean) => {
    if (wanted === undefined) return [];
    const have = rows.filter(is);
    const others = await find(tx, userId, projectId, wanted);
    await tx.ticketLink.deleteMany({ where: { id: { in: have.filter((row) => !wanted.includes(row.number)).map((row) => row.linkId) } } });
    const added = others.filter((other) => !have.some((row) => row.id === other.id)).map((other) => other.id);
    added.forEach((other) => touched.add(other));
    return added;
  };

  const blockers = await match(patch.blockedBy, isBlocker);
  if (blockers.length) {
    await refuseLoop(tx, projectId, id, blockers);
    await tx.ticketLink.createMany({ data: blockers.map((fromId) => ({ fromId, toId: id, kind: "BLOCKS" as const })) });
  }
  if (patch.relatesTo?.includes(number)) throw new RefusedError("A ticket cannot be related to itself");
  const related = await match(patch.relatesTo, isRelated);
  // One row for both directions: the smaller id first.
  await tx.ticketLink.createMany({ data: related.map((other) => ({ fromId: other < id ? other : id, toId: other < id ? id : other, kind: "RELATES" as const })) });

  // Only what adds a link can go over, so a ticket that is over can still lose some.
  if (touched.size) touched.add(id);
  for (const end of touched) {
    if ((await linkRows(tx, end)).length > TICKET_LIMITS.links) throw new RefusedError(LINKS_MESSAGE);
  }
}

/** For a restored ticket: drops its parent, and its children's, where the tickets have changed so that the link no longer fits. */
export async function mendParents(tx: Tx, userId: string, ticketId: string): Promise<void> {
  const select = { id: true, number: true, type: true, parentId: true } as const;
  const check = async (child: { id: string; number: number; type: TicketType }, parentId: string) => {
    const parent = await tx.ticket.findFirst({ where: { id: parentId, userId, deletedAt: null }, select });
    // One that is deleted is looked at when it is restored itself.
    if (!parent || !parentRefusal({ ...child, hasChildren: await hasChildren(tx, child.id) }, await asParent(tx, parent))) return;
    await tx.ticket.update({ where: { id: child.id, userId }, data: { parentId: null } });
  };
  const ticket = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId, userId }, select });
  if (ticket.parentId) await check(ticket, ticket.parentId);
  for (const child of await tx.ticket.findMany({ where: { userId, parentId: ticketId, deletedAt: null }, select, orderBy: { number: "asc" } })) {
    await check(child, ticketId);
  }
}
