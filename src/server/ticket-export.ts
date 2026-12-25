import "server-only";
import { db } from "@/lib/db";
import type { ExactProject } from "@/lib/fern/tickets";
import { projectMarkdown } from "@/lib/fern/ticket-export";
import { ProjectNotFoundError } from "./ticket-order";
import { detailInclude, toDetail } from "./tickets";

/** A project and all its tickets as one Markdown text. Deleted tickets are left out. */
export async function exportProject(userId: string, { key, id }: ExactProject): Promise<string> {
  const project = await db.project.findFirst({ where: { userId, key, id }, select: { id: true, key: true, name: true, description: true, repoUrl: true } });
  if (!project) throw new ProjectNotFoundError();
  const rows = await db.ticket.findMany({ where: { userId, projectId: project.id, deletedAt: null }, include: detailInclude, orderBy: { number: "asc" } });
  return projectMarkdown(project, rows.map(toDetail));
}
