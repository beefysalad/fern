import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { RefusedError } from "@/lib/fern/refused";
import { projectInputSchema, projectPatchSchema, type ExactProject, type ProjectView } from "@/lib/fern/tickets";
import { lockProject, ProjectNotFoundError } from "./ticket-order";

export { ProjectNotFoundError };

/** The person's projects, oldest first, with their ticket counts. `only` narrows it to one project. */
async function views(userId: string, only?: string): Promise<ProjectView[]> {
  // An epic holds tickets and is not one to do.
  const tickets = { userId, deletedAt: null, type: { not: "EPIC" as const }, ...(only ? { projectId: only } : {}) };
  const [projects, counts, doing] = await Promise.all([
    db.project.findMany({ where: { userId, ...(only ? { id: only } : {}) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.ticket.groupBy({ by: ["projectId", "status"], where: { ...tickets, wontDo: false }, _count: true }),
    db.ticket.findMany({
      where: { ...tickets, status: "DOING" }, select: { projectId: true, number: true, title: true, leftOff: true },
      orderBy: [{ updatedAt: "desc" }, { number: "desc" }],
    }),
  ]);
  return projects.map((p) => {
    const count = (status?: string) => counts
      .filter((c) => c.projectId === p.id && (!status || c.status === status))
      .reduce((sum, c) => sum + c._count, 0);
    const current = doing.find((t) => t.projectId === p.id);
    return {
      id: p.id, key: p.key, name: p.name, color: p.color, description: p.description, repoUrl: p.repoUrl, parked: p.parkedAt !== null,
      open: count() - count("DONE"), doing: count("DOING"), done: count("DONE"), total: count(),
      current: current ? { number: current.number, title: current.title, leftOff: current.leftOff } : null,
    };
  });
}

/** Active projects first, then parked ones. */
export async function listProjects(userId: string): Promise<ProjectView[]> {
  const all = await views(userId);
  return all.sort((a, b) => Number(a.parked) - Number(b.parked));
}

export async function createProject(userId: string, input: unknown): Promise<ProjectView> {
  const data = projectInputSchema.parse(input);
  try {
    const { id } = await db.project.create({ data: { ...data, userId }, select: { id: true } });
    return (await views(userId, id))[0];
  } catch (error) {
    // The unique index decides, so two requests at once cannot both get the code.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new RefusedError("You already use that short code");
    throw error;
  }
}

export async function updateProject(userId: string, project: ExactProject, patch: unknown): Promise<ProjectView> {
  const { parked, ...data } = projectPatchSchema.parse(patch);
  const id = await db.$transaction(async (tx) => {
    const { id } = await lockProject(tx, userId, project.key, project.id);
    const { parkedAt } = await tx.project.findUniqueOrThrow({ where: { id }, select: { parkedAt: true } });
    await tx.project.update({
      where: { id, userId },
      data: { ...data, parkedAt: parked === undefined ? undefined : parked ? (parkedAt ?? new Date()) : null },
    });
    return id;
  });
  return (await views(userId, id))[0];
}

/** Permanent, and takes the tickets with it, so the short code has to be typed. */
export async function deleteProject(userId: string, { key, id }: ExactProject, confirm: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key, id);
    if (confirm !== project.key) throw new RefusedError("Type the short code to delete this project");
    await tx.project.delete({ where: { id: project.id, userId } });
  });
}
