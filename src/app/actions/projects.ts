"use server";

import { z } from "zod";
import { projectInputSchema, projectPatchSchema, type ExactProject, type ProjectInput, type ProjectPatch, type ProjectView } from "@/lib/fern/tickets";
import { answer, exactProjectSchema, type Rejected } from "@/server/action-reply";
import { createProject, deleteProject, listProjects, updateProject } from "@/server/projects";
import { requireUser } from "@/server/session";
import { exportProject } from "@/server/ticket-export";

const confirmSchema = z.string({ error: "Type the short code to delete this project" });

export async function fetchProjects(): Promise<{ ok: true; projects: ProjectView[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, projects: await listProjects(u.id) }));
}

export async function addProject(input: ProjectInput): Promise<{ ok: true; project: ProjectView } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, project: await createProject(u.id, projectInputSchema.parse(input)) }));
}

export async function editProject(project: ExactProject, patch: ProjectPatch): Promise<{ ok: true; project: ProjectView } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, project: await updateProject(u.id, exactProjectSchema.parse(project), projectPatchSchema.parse(patch)) }));
}

/** `confirm` is what the person typed; the server compares it with the project's code. */
export async function removeProject(project: ExactProject, confirm: string): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await deleteProject(u.id, exactProjectSchema.parse(project), confirmSchema.parse(confirm));
    return { ok: true };
  });
}

export async function projectAsMarkdown(project: ExactProject): Promise<{ ok: true; markdown: string } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, markdown: await exportProject(u.id, exactProjectSchema.parse(project)) }));
}
