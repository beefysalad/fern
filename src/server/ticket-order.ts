import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Place, TicketStatus } from "@/lib/fern/tickets";

export type Tx = Prisma.TransactionClient;

export class ProjectNotFoundError extends Error {
  constructor() { super("Project not found"); }
}

/** The order of a column. The later keys only settle equal positions. */
export const TICKET_ORDER = [{ position: "asc" }, { createdAt: "desc" }, { id: "asc" }] satisfies Prisma.TicketOrderByWithRelationInput[];

export const STEP = 1024;
const MIN_POSITION = -2147483648;
const MAX_POSITION = 2147483647;

type LockedProject = { id: string; key: string; nextNumber: number; parkedAt: Date | null };

/**
 * Every write to a project or its tickets takes this lock first, so they happen one at a time.
 * With an id, a project that has the code now but is not that one is missing.
 */
export async function lockProject(tx: Tx, userId: string, key: string, id?: string): Promise<LockedProject> {
  const [project] = await tx.$queryRaw<LockedProject[]>`
    SELECT "id", "key", "nextNumber", "parkedAt" FROM "Project" WHERE "userId" = ${userId} AND "key" = ${key} FOR UPDATE`;
  if (!project || (id !== undefined && project.id !== id)) throw new ProjectNotFoundError();
  return project;
}

/**
 * The position that puts a ticket at `place` in a column, renumbering the column when no whole number fits.
 * A neighbour that is not in the column means the top. A ticket already at `place` keeps its position.
 */
export async function positionFor(tx: Tx, projectId: string, status: TicketStatus, place: Place, movingId?: string): Promise<number> {
  const column = await tx.ticket.findMany({
    where: { projectId, status, deletedAt: null }, select: { id: true, position: true }, orderBy: TICKET_ORDER,
  });
  const moving = column.find((t) => t.id === movingId);
  const others = column.filter((t) => t.id !== movingId);
  let index = 0;
  if (place !== "top") {
    const neighbour = "before" in place ? place.before : place.after;
    if (moving && neighbour === moving.id) return moving.position;
    const found = others.findIndex((t) => t.id === neighbour);
    if (found >= 0) index = "before" in place ? found : found + 1;
  }
  const above = others[index - 1]?.position;
  const below = others[index]?.position;
  const between = (position: number) => (above === undefined || position > above) && (below === undefined || position < below);
  if (moving && between(moving.position)) return moving.position;

  const position = above === undefined ? (below === undefined ? 0 : below - STEP)
    : below === undefined ? above + STEP
      : Math.floor((above + below) / 2);
  if (position >= MIN_POSITION && position <= MAX_POSITION && between(position)) return position;

  // Raw SQL leaves updatedAt alone: renumbering is not an edit of these tickets.
  const renumbered = others.map((t, i) => Prisma.sql`(${t.id}, ${(i < index ? i : i + 1) * STEP}::int)`);
  await tx.$executeRaw`
    UPDATE "Ticket" SET "position" = v.position
    FROM (VALUES ${Prisma.join(renumbered)}) AS v(id, position)
    WHERE "Ticket"."id" = v.id AND "Ticket"."projectId" = ${projectId}`;
  return index * STEP;
}
