import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { IMAGE_TYPE, imageKind, LOGO, NOT_AN_IMAGE, type ImageKind } from "@/lib/fern/logo";
import { RefusedError } from "@/lib/fern/refused";
import type { ExactProject, ProjectView } from "@/lib/fern/tickets";
import { viewProject } from "./projects";
import { discardFile, logoKey, readFile, saveFile, storageReady } from "./storage";
import { lockProject } from "./ticket-order";

/** Puts `logo` on the project and gives back the one it had. */
async function swap(userId: string, { key, id }: ExactProject, logo: string | null): Promise<string | null> {
  return db.$transaction(async (tx) => {
    const project = await lockProject(tx, userId, key, id);
    const { logo: old } = await tx.project.findUniqueOrThrow({ where: { id: project.id }, select: { logo: true } });
    await tx.project.update({ where: { id: project.id, userId }, data: { logo } });
    return old;
  });
}

/** The new file is there before the project names it, and the old one goes only afterwards, so a project never names a file that Fern deleted. */
export async function setLogo(userId: string, project: ExactProject, bytes: Uint8Array<ArrayBuffer>): Promise<ProjectView> {
  if (bytes.length > LOGO.sendBytes) throw new RefusedError("That image is too big.");
  const kind = imageKind(bytes);
  if (!kind) throw new RefusedError(NOT_AN_IMAGE);
  const file = `${randomUUID()}.${kind}`;
  let old: string | null;
  try {
    await saveFile(logoKey(userId, file), bytes, IMAGE_TYPE[kind]);
    old = await swap(userId, project, file);
  } catch (error) {
    // Either step can have worked with only its answer lost, so the file goes only if no project names it.
    const named = await db.project.count({ where: { userId, logo: file } }).catch(() => 1);
    if (!named) await discardFile(logoKey(userId, file));
    throw error;
  }
  if (old) await discardFile(logoKey(userId, old));
  return viewProject(userId, project.id);
}

export async function clearLogo(userId: string, project: ExactProject): Promise<ProjectView> {
  const old = await swap(userId, project, null);
  if (old) await discardFile(logoKey(userId, old));
  return viewProject(userId, project.id);
}

/** Null unless this is the logo a project of this person has now. */
export async function readLogo(userId: string, projectId: string, file: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  if (!storageReady()) return null;
  const project = await db.project.findFirst({ where: { id: projectId, userId, logo: file }, select: { id: true } });
  const body = project && await readFile(logoKey(userId, file));
  return body ? { body, type: IMAGE_TYPE[file.split(".")[1] as ImageKind] } : null;
}
