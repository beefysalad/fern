"use server";

import { z } from "zod";
import { LOGO, NOT_AN_IMAGE } from "@/lib/fern/logo";
import { RefusedError } from "@/lib/fern/refused";
import { projectInputSchema, projectPatchSchema, type ExactProject, type ProjectInput, type ProjectPatch, type ProjectView } from "@/lib/fern/tickets";
import { answer, exactProjectSchema, type Rejected } from "@/server/action-reply";
import { clearLogo, setLogo } from "@/server/project-logo";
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

/** The picture comes in the form's "logo" field, already made small by the browser. */
export async function saveProjectLogo(project: ExactProject, form: FormData): Promise<{ ok: true; project: ProjectView } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    const exact = exactProjectSchema.parse(project);
    const file = form instanceof FormData ? form.get("logo") : null;
    if (!(file instanceof File)) throw new RefusedError(NOT_AN_IMAGE);
    if (file.size > LOGO.sendBytes) throw new RefusedError("That image is too big.");
    return { ok: true, project: await setLogo(u.id, exact, new Uint8Array(await file.arrayBuffer())) };
  });
}

export async function removeProjectLogo(project: ExactProject): Promise<{ ok: true; project: ProjectView } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, project: await clearLogo(u.id, exactProjectSchema.parse(project)) }));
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
