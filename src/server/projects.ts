import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { addDays, todayIn } from "@/lib/fern/dates";
import { RefusedError } from "@/lib/fern/refused";
import { projectInputSchema, projectPatchSchema, type ExactProject, type ProjectView } from "@/lib/fern/tickets";
import { discardFile, logoKey, storageReady } from "./storage";
import { lockProject, ProjectNotFoundError, TICKET_ORDER, type Tx } from "./ticket-order";

export { ProjectNotFoundError };

const DUE_SOON_DAYS = 14;

/** The person's projects, oldest first, with what their cards show. `only` narrows it to one project. */
async function views(userId: string, only?: string, now: Date = new Date()): Promise<ProjectView[]> {
  const preference = await db.preference.findUnique({ where: { userId }, select: { timeZone: true } });
  const today = todayIn(preference?.timeZone ?? "UTC", now);
  // An epic holds tickets and is not one to do.
  const tickets = { userId, deletedAt: null, type: { not: "EPIC" }, ...(only ? { projectId: only } : {}) } satisfies Prisma.TicketWhereInput;
  const waiting = { linksTo: { some: { kind: "BLOCKS", from: { deletedAt: null, status: { not: "DONE" } } } } } satisfies Prisma.TicketWhereInput;
  const shown = { projectId: true, number: true, title: true, type: true, leftOff: true, status: true } satisfies Prisma.TicketSelect;
  const [projects, counts, doing, next, dated, blocked, activity] = await Promise.all([
    db.project.findMany({ where: { userId, ...(only ? { id: only } : {}) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.ticket.groupBy({ by: ["projectId", "status"], where: { ...tickets, wontDo: false }, _count: true }),
    db.ticket.findMany({ where: { ...tickets, status: "DOING" }, select: shown, orderBy: [{ updatedAt: "desc" }, { number: "desc" }] }),
    db.ticket.findMany({ where: { ...tickets, status: "NEXT" }, select: shown, orderBy: TICKET_ORDER }),
    db.ticket.findMany({
      where: { ...tickets, status: { not: "DONE" }, dueDate: { not: null } }, orderBy: [{ dueDate: "asc" }, ...TICKET_ORDER],
      select: { projectId: true, number: true, title: true, type: true, priority: true, dueDate: true, _count: { select: { linksTo: { where: waiting.linksTo.some } } } },
    }),
    db.ticket.groupBy({ by: ["projectId"], where: { ...tickets, status: { not: "DONE" }, ...waiting }, _count: true }),
    // Notes do not touch the ticket's own row.
    db.$queryRaw<{ projectId: string; at: Date }[]>`
      SELECT t."projectId", GREATEST(MAX(t."updatedAt"), MAX(a."createdAt"), MAX(a."editedAt")) AS at
      FROM "Ticket" t LEFT JOIN "TicketActivity" a ON a."ticketId" = t."id"
      WHERE t."userId" = ${userId} AND t."deletedAt" IS NULL GROUP BY t."projectId"`,
  ]);
  const soon = addDays(today, DUE_SOON_DAYS);
  return projects.map((p) => {
    const mine = <T extends { projectId: string }>(rows: T[]) => rows.filter((row) => row.projectId === p.id);
    const count = (status?: string) => mine(counts).filter((c) => !status || c.status === status).reduce((sum, c) => sum + c._count, 0);
    const [inDoing, inNext] = [mine(doing), mine(next)];
    const due = mine(dated).map((t) => ({ number: t.number, title: t.title, type: t.type, priority: t.priority, dueDate: t.dueDate!.toISOString().slice(0, 10), blocked: t._count.linksTo > 0 }));
    const nextDue = due.find((t) => t.dueDate >= today);
    const current = inDoing[0];
    return {
      id: p.id, key: p.key, name: p.name, color: p.color, description: p.description, repoUrl: p.repoUrl, parked: p.parkedAt !== null, pinnedAt: p.pinnedAt?.toISOString() ?? null, logo: storageReady() ? p.logo : null,
      open: count() - count("DONE"), doing: count("DOING"), done: count("DONE"), total: count(),
      current: current ? { number: current.number, title: current.title, leftOff: current.leftOff } : null,
      next: count("NEXT"), backlog: count("BACKLOG"),
      overdue: due.filter((t) => t.dueDate < today).length, blocked: mine(blocked)[0]?._count ?? 0,
      nextDue: nextDue ? { number: nextDue.number, title: nextDue.title, dueDate: nextDue.dueDate } : null,
      focus: (inDoing.length ? inDoing : inNext).slice(0, 2).map(({ number, title, type, leftOff, status }) => ({ number, title, type, leftOff, status })),
      due: due.filter((t) => t.dueDate <= soon), today,
      lastActivity: (mine(activity)[0]?.at ?? p.createdAt).toISOString(),
    };
  });
}

/** Active projects first, then parked ones. */
export async function listProjects(userId: string, now?: Date): Promise<ProjectView[]> {
  const all = await views(userId, undefined, now);
  return all.sort((a, b) => Number(a.parked) - Number(b.parked));
}

/** One project as its card shows it, after a change to it. */
export async function viewProject(userId: string, id: string): Promise<ProjectView> {
  const [project] = await views(userId, id);
  if (!project) throw new ProjectNotFoundError();
  return project;
}

export async function createProject(userId: string, input: unknown): Promise<ProjectView> {
  return (await views(userId, await addProject(db, userId, input)))[0];
}

/** Also inside another change, so that a new project is not left behind when the rest fails. */
export async function addProject(tx: Tx, userId: string, input: unknown): Promise<string> {
  const data = projectInputSchema.parse(input);
  try {
    return (await tx.project.create({ data: { ...data, userId }, select: { id: true } })).id;
  } catch (error) {
    // The unique index decides, so two requests at once cannot both get the code.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new RefusedError("You already use that short code");
    throw error;
  }
}

export async function updateProject(userId: string, project: ExactProject, patch: unknown): Promise<ProjectView> {
  const { parked, pinned, ...data } = projectPatchSchema.parse(patch);
  const id = await db.$transaction(async (tx) => {
    const { id } = await lockProject(tx, userId, project.key, project.id);
    const { parkedAt, pinnedAt } = await tx.project.findUniqueOrThrow({ where: { id }, select: { parkedAt: true, pinnedAt: true } });
    await tx.project.update({
      where: { id, userId },
      data: {
        ...data,
        parkedAt: parked === undefined ? undefined : parked ? (parkedAt ?? new Date()) : null,
        pinnedAt: pinned === undefined ? undefined : pinned ? (pinnedAt ?? new Date()) : null,
      },
    });
    return id;
  });
  return (await views(userId, id))[0];
}

/** Permanent, and takes the tickets with it, so the short code has to be typed. */
export async function deleteProject(userId: string, { key, id }: ExactProject, confirm: string): Promise<void> {
  const logo = await db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key, id);
    if (confirm !== project.key) throw new RefusedError("Type the short code to delete this project");
    return (await tx.project.delete({ where: { id: project.id, userId }, select: { logo: true } })).logo;
  });
  if (logo) await discardFile(logoKey(userId, logo));
}
