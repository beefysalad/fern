import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { RefusedError } from "@/lib/fern/refused";
import { historyOf } from "@/lib/fern/ticket-history";
import { parentRefusal } from "@/lib/fern/ticket-parent";
import {
  bulkFieldsSchema, DATES_MESSAGE, datesInOrder, fieldsToUndo, labelChangeSchema, LABELS_MESSAGE, placeBack, refOf, statusSchema, TICKET_LIMITS, withLabel,
  type BulkChange, type Stored, type TicketCard, type TicketName, type TicketStatus, type TicketType, type WasChanged,
} from "@/lib/fern/tickets";
import { NO_TICKET } from "./ticket-links";
import { lockProject, ProjectNotFoundError, STEP, TICKET_ORDER, type Tx } from "./ticket-order";
import {
  cardInclude, colorFor, dayOf, dropOldDeleted, logTime, moveLine, moveSchema, neighbours, sameStanding, standingAfter, storedOf, TicketNotFoundError, toCard,
} from "./tickets";

// The project's tickets are read once, changed here, and written together: a query for each ticket would hold the
// project's lock for seconds.

const NOT_TICKETS = "Those are not tickets";
const nameShape = { id: z.string({ error: NOT_TICKETS }).max(100, NOT_TICKETS), number: z.int({ error: NOT_TICKETS }).positive(NOT_TICKETS) };
const many = <T extends z.ZodType<TicketName>>(item: T) =>
  z.array(item, { error: NOT_TICKETS }).min(1, "Pick a ticket first").max(TICKET_LIMITS.bulk, `At most ${TICKET_LIMITS.bulk} tickets at once`)
    .refine((items) => new Set(items.map((t) => t.id)).size === items.length, "A ticket is there twice");
export const namesSchema = many(z.object(nameShape, { error: NOT_TICKETS }));
export const changesSchema = many(z.object({
  ...nameShape, move: moveSchema.optional(), patch: bulkFieldsSchema.optional(), label: labelChangeSchema.optional(),
}, { error: NOT_TICKETS }));
/** `back` finds a ticket's old place once the ones before it are back in theirs. */
type Asked = z.output<typeof changesSchema>[number];
type Change = Omit<Asked, "move"> & { move?: NonNullable<Asked["move"]> & { doneAt?: string }; back?: Pick<WasChanged, "above" | "below"> };

const fields = bulkFieldsSchema.shape;
const storedSchema = z.object({
  type: fields.type.unwrap(), priority: fields.priority.unwrap(), size: fields.size.unwrap(), labels: fields.labels.unwrap(), dueDate: fields.dueDate.unwrap(),
  parent: fields.parent.unwrap(), color: fields.color.unwrap(), showOnToday: fields.showOnToday.unwrap(), status: statusSchema, wontDo: z.boolean(),
  doneAt: z.iso.datetime().nullable(),
}).refine((t) => (t.status === "DONE" ? t.doneAt !== null : t.doneAt === null && !t.wontDo), "That is not a ticket's state");
const neighbour = z.string().max(100).nullable();
export const wasSchema = many(z.object({ ...nameShape, before: storedSchema, after: storedSchema, moved: z.boolean(), above: neighbour, below: neighbour }, { error: NOT_TICKETS }));

const live = {
  id: true, number: true, type: true, status: true, priority: true, size: true, labels: true, startDate: true, dueDate: true, parentId: true,
  color: true, showOnToday: true, wontDo: true, doneAt: true, position: true,
} as const;

/** Locks the project and reads its tickets in column order. */
async function lockTickets(tx: Tx, userId: string, key: string) {
  const project = await lockProject(tx, userId, key).catch((error) => {
    throw error instanceof ProjectNotFoundError ? new TicketNotFoundError() : error;
  });
  const rows = await tx.ticket.findMany({ where: { userId, projectId: project.id, deletedAt: null }, select: live, orderBy: TICKET_ORDER });
  return { projectId: project.id, rows };
}
type Row = Awaited<ReturnType<typeof lockTickets>>["rows"][number];
type Family = Pick<Row, "id" | "number" | "type" | "parentId">;

/** Says why a ticket does not fit under its parent, among tickets as they are now. A parent that is not there is no parent. */
function familyCheck(tickets: Family[]) {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const parentOf = (t: Family) => (t.parentId ? byId.get(t.parentId) : undefined);
  return (t: Family): string | null => {
    const parent = parentOf(t);
    if (!parent) return null;
    const hasChildren = tickets.some((other) => other.parentId === t.id);
    return parentRefusal({ number: t.number, type: t.type, hasChildren }, { number: parent.number, type: parent.type, parentType: parentOf(parent)?.type ?? null });
  };
}

const readCards = async (userId: string, names: TicketName[]): Promise<TicketCard[]> =>
  (await db.ticket.findMany({ where: { userId, id: { in: names.map((t) => t.id) }, deletedAt: null }, include: cardInclude })).map(toCard);

/**
 * Changes many tickets of a project, each in its own way, or none of them when one is refused. They move one after another,
 * so of several sent to the top the last ends up first. Gives back the changed cards, and what Undo needs.
 */
export async function changeTickets(userId: string, key: string, input: BulkChange[]): Promise<{ tickets: TicketCard[]; was: WasChanged[] }> {
  const changes = changesSchema.parse(input);
  const was = await applyChanges(userId, key, () => changes);
  return { tickets: await readCards(userId, changes), was };
}

/**
 * Puts tickets back as they were before a change, or none when one of them is no longer as the change left it. Only what
 * the change altered counts, and a ticket that is back already is left alone, as the first answer may have been lost.
 */
export async function undoChanges(userId: string, key: string, input: WasChanged[]): Promise<TicketCard[]> {
  const undos = wasSchema.parse(input);
  await applyChanges(userId, key, (stored) => undos.flatMap((undo): Change[] => {
    const { id, number, before, after, moved, above, below } = undo;
    const now = stored(id, number);
    const { status, wontDo, doneAt, ...patch } = fieldsToUndo(undo);
    const stands = status !== undefined || wontDo !== undefined || doneAt !== undefined;
    // How a ticket stands is one thing: a finish time or Won't do means nothing without the column it goes with.
    const touched = new Set<string>([...Object.keys(patch), ...(stands ? ["status", "wontDo", "doneAt", "showOnToday"] : moved ? ["status"] : []), ...(patch.type ? ["color"] : [])]);
    const isLike = (then: Stored) => [...touched].every((field) => JSON.stringify(now[field as keyof Stored]) === JSON.stringify(then[field as keyof Stored]));
    if ((stands || Object.keys(patch).length > 0) && isLike(before)) return [];
    if (!isLike(after)) throw new RefusedError(`${refOf({ key, number })}: It was changed since, so nothing was put back`);
    // Only an epic has a color, and any other type loses it by itself.
    if (before.type !== "EPIC") delete patch.color;
    return [{
      id, number, patch, ...(moved ? { back: { above, below } } : {}),
      ...(stands || moved ? { move: { status: before.status, wontDo: before.wontDo, ...(before.doneAt ? { doneAt: before.doneAt } : {}) } } : {}),
    }];
  }));
  return readCards(userId, undos);
}

/** `plan` gets a look at the tickets as they are stored, once nobody else can change them. Tells what was done, from the top of each column down. */
async function applyChanges(userId: string, key: string, plan: (stored: (id: string, number: number) => Stored) => Change[]): Promise<WasChanged[]> {
  return db.$transaction(async (tx) => {
    const { projectId, rows } = await lockTickets(tx, userId, key);
    const before = new Map(rows.map((row) => [row.id, row]));
    const after = new Map(rows.map((row) => [row.id, { ...row }]));
    const byNumber = new Map(rows.map((row) => [row.number, row]));
    const parentNumber = (row: Row) => (row.parentId ? before.get(row.parentId)?.number ?? null : null);
    const stored = (row: Row) => storedOf(row, parentNumber(row));
    const changes = plan((id, number) => {
      const row = before.get(id);
      if (row?.number !== number) throw new TicketNotFoundError();
      return stored(row);
    });
    const moved = new Set<string>();
    const refuse = (number: number, why: string) => { throw new RefusedError(`${refOf({ key, number })}: ${why}`); };
    const columns = new Map<TicketStatus, string[]>();
    const column = (status: TicketStatus) => {
      if (!columns.has(status)) columns.set(status, rows.filter((row) => row.status === status).map((row) => row.id));
      return columns.get(status)!;
    };

    for (const { id, number, move, patch = {}, label, back } of changes) {
      const row = after.get(id);
      if (!row || row.number !== number) throw new TicketNotFoundError();
      if (move) {
        const { status } = move;
        if (row.status !== status || move.place !== undefined || back) {
          moved.add(id);
          const from = column(row.status);
          from.splice(from.indexOf(id), 1);
          const to = column(status);
          const place = back ? placeBack(back, to) : move.place ?? "top";
          const found = place === "top" ? -1 : to.indexOf("before" in place ? place.before : place.after);
          to.splice(found < 0 ? 0 : place !== "top" && "after" in place ? found + 1 : found, 0, id);
        }
        Object.assign(row, standingAfter(row, move));
      }
      const { parent, dueDate, color, showOnToday, ...fields } = patch;
      const type: TicketType = fields.type ?? row.type;
      if (parent !== undefined) {
        const to = parent === null ? null : byNumber.get(parent);
        if (to === undefined) throw new RefusedError(NO_TICKET);
        row.parentId = to?.id ?? null;
      }
      Object.assign(row, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));
      if (label) row.labels = withLabel(row.labels, label);
      if (row.labels.length > TICKET_LIMITS.labels) refuse(number, LABELS_MESSAGE);
      if (dueDate !== undefined) row.dueDate = dueDate === null ? null : new Date(`${dueDate}T00:00:00.000Z`);
      if (!datesInOrder({ startDate: dayOf(row.startDate), dueDate: dayOf(row.dueDate) })) refuse(number, DATES_MESSAGE);
      row.color = colorFor(type, number, color, row.color);
      row.showOnToday = row.status === "DONE" || type === "EPIC" ? false : showOnToday ?? row.showOnToday;
    }

    // Only now, because tickets of one change can depend on each other.
    const all = [...after.values()];
    const misfit = familyCheck(all);
    for (const row of all) {
      if (before.get(row.id)!.type === "EPIC" && row.type !== "EPIC" && all.some((t) => t.parentId === row.id)) refuse(row.number, "Move its tickets out of this epic first");
      const why = misfit(row);
      if (why) refuse(row.number, why);
    }

    const lines: { ticketId: string; text: string }[] = [];
    const changed = changes.map(({ id }) => after.get(id)!).filter((row) => {
      const was = before.get(row.id)!;
      const tracked = (t: Row) => ({
        ...t, startDate: dayOf(t.startDate), dueDate: dayOf(t.dueDate), parent: parentNumber(t),
        shipsIn: null, environment: null, branch: null, prUrl: null, issueUrl: null, linkUrl: null, blockedBy: [], relatesTo: [],
      });
      const said = [moveLine(was, row), ...historyOf(key, tracked(was), tracked(row))].filter((line) => line !== null);
      lines.push(...said.map((text) => ({ ticketId: row.id, text })));
      return said.length > 0 || row.color !== was.color || !sameStanding(was, row);
    });

    if (changed.length) {
      await tx.$executeRaw`
        UPDATE "Ticket" t SET "type" = v."type", "status" = v."status", "priority" = v."priority", "size" = v."size", "labels" = v."labels", "dueDate" = v."dueDate",
          "parentId" = v."parentId", "color" = v."color", "showOnToday" = v."showOnToday", "wontDo" = v."wontDo", "doneAt" = v."doneAt", "updatedAt" = ${new Date()}
        FROM jsonb_to_recordset(${JSON.stringify(changed.map((row) => ({ ...row, dueDate: dayOf(row.dueDate) })))}::jsonb) AS v(
          "id" text, "type" "TicketType", "status" "TicketStatus", "priority" "TicketPriority", "size" "TicketSize", "labels" text[], "dueDate" date,
          "parentId" text, "color" text, "showOnToday" boolean, "wontDo" boolean, "doneAt" timestamptz)
        WHERE t."id" = v."id" AND t."userId" = ${userId} AND t."projectId" = ${projectId}`;
    }
    const places = [...columns.values()].flatMap((ids) => {
      const inOrder = ids.every((id, i) => i === 0 || after.get(ids[i - 1])!.position < after.get(id)!.position);
      return inOrder ? [] : ids.map((id, i) => ({ id, position: i * STEP }));
    });
    if (places.length) {
      // updatedAt stays: a new number for a place is not an edit.
      await tx.$executeRaw`
        UPDATE "Ticket" t SET "position" = v."position" FROM jsonb_to_recordset(${JSON.stringify(places)}::jsonb) AS v("id" text, "position" int)
        WHERE t."id" = v."id" AND t."userId" = ${userId} AND t."projectId" = ${projectId}`;
    }
    if (lines.length) {
      await tx.ticketActivity.createMany({ data: lines.map((line) => ({ ...line, kind: "HISTORY" as const, actor: "OWNER" as const, createdAt: logTime() })) });
    }
    const asked = new Set(changes.map((t) => t.id));
    return rows.filter((row) => asked.has(row.id)).map((row) => ({
      id: row.id, number: row.number, before: stored(row), after: stored(after.get(row.id)!), moved: moved.has(row.id),
      ...neighbours(rows.filter((t) => t.status === row.status).map((t) => t.id), row.id),
    }));
  });
}

/** Hides many tickets together, or none when one is not there. */
export async function deleteTickets(userId: string, key: string, input: TicketName[], now = new Date()): Promise<void> {
  const names = namesSchema.parse(input);
  await db.$transaction(async (tx) => {
    const { rows } = await lockTickets(tx, userId, key);
    const numbers = new Map(rows.map((row) => [row.id, row.number]));
    if (names.some((t) => numbers.get(t.id) !== t.number)) throw new TicketNotFoundError();
    await tx.ticket.updateMany({ where: { userId, id: { in: names.map((t) => t.id) } }, data: { deletedAt: now } });
  });
  await dropOldDeleted(userId, now);
}

/** Brings deleted tickets back as they were, except where a ticket no longer fits under its parent. */
export async function restoreTickets(userId: string, key: string, input: TicketName[]): Promise<TicketCard[]> {
  const names = namesSchema.parse(input);
  await db.$transaction(async (tx) => {
    const { projectId, rows } = await lockTickets(tx, userId, key);
    const back = await tx.ticket.findMany({ where: { userId, projectId, deletedAt: { not: null }, id: { in: names.map((t) => t.id) } }, select: live });
    if (names.some((t) => !back.some((row) => row.id === t.id && row.number === t.number))) throw new TicketNotFoundError();
    await tx.ticket.updateMany({ where: { userId, id: { in: back.map((t) => t.id) } }, data: { deletedAt: null } });
    // The ones that come back give way to what has changed meanwhile, so they are looked at first.
    const tickets = [...back.sort((a, b) => a.number - b.number), ...rows];
    const misfit = familyCheck(tickets);
    const orphans: string[] = [];
    for (const ticket of tickets) {
      if (!misfit(ticket)) continue;
      ticket.parentId = null;
      orphans.push(ticket.id);
    }
    if (orphans.length) await tx.ticket.updateMany({ where: { userId, id: { in: orphans } }, data: { parentId: null } });
  });
  return readCards(userId, names);
}
