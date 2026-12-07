"use server";

import { z } from "zod";
import { PageDocError } from "@/lib/fern/page-doc";
import { requireUser } from "@/server/session";
import {
  createPage, deletePageForever, getPage, listPageTree, listTrash, movePage, pinPage, reorderPages, restorePage, savePage, searchPages, trashPage,
} from "@/server/pages";

type SaveInput = Parameters<typeof savePage>[2];
type CreateInput = NonNullable<Parameters<typeof createPage>[1]>;
type MoveInput = Parameters<typeof movePage>[2];

export async function fetchPageTree() { const u = await requireUser(); return listPageTree(u.id); }
export async function fetchTrash() { const u = await requireUser(); return listTrash(u.id); }
export async function fetchPage(id: string) { const u = await requireUser(); return getPage(u.id, id); }
export async function addPage(input: CreateInput) { const u = await requireUser(); return createPage(u.id, input); }
export type WriteResult = Awaited<ReturnType<typeof savePage>> | { ok: false; rejected: "invalid" | "missing" };
/** A save that can never succeed (a bad document, a page that is gone) comes back as a result, so the editor does not retry it forever. */
export async function writePage(id: string, input: SaveInput): Promise<WriteResult> {
  const u = await requireUser();
  try { return await savePage(u.id, id, input); } catch (error) {
    if (error instanceof PageDocError || error instanceof z.ZodError) return { ok: false, rejected: "invalid" };
    if (error instanceof Error && /not found/i.test(error.message)) return { ok: false, rejected: "missing" };
    throw error;
  }
}
export async function relocatePage(id: string, input: MoveInput) { const u = await requireUser(); await movePage(u.id, id, input); }
export async function sortPages(parentId: string | null, ids: string[]) { const u = await requireUser(); await reorderPages(u.id, parentId, ids); }
export async function setPagePinned(id: string, pinned: boolean) { const u = await requireUser(); await pinPage(u.id, id, pinned); }
export async function removePage(id: string) { const u = await requireUser(); await trashPage(u.id, id); }
export async function bringBackPage(id: string) { const u = await requireUser(); await restorePage(u.id, id); }
export async function eraseTrashedPage(id: string) { const u = await requireUser(); await deletePageForever(u.id, id); }
export async function findPages(query: string) { const u = await requireUser(); return searchPages(u.id, query); }
