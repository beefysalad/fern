"use server";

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
export async function writePage(id: string, input: SaveInput) { const u = await requireUser(); return savePage(u.id, id, input); }
export async function relocatePage(id: string, input: MoveInput) { const u = await requireUser(); await movePage(u.id, id, input); }
export async function sortPages(parentId: string | null, ids: string[]) { const u = await requireUser(); await reorderPages(u.id, parentId, ids); }
export async function setPagePinned(id: string, pinned: boolean) { const u = await requireUser(); await pinPage(u.id, id, pinned); }
export async function removePage(id: string) { const u = await requireUser(); await trashPage(u.id, id); }
export async function bringBackPage(id: string) { const u = await requireUser(); await restorePage(u.id, id); }
export async function eraseTrashedPage(id: string) { const u = await requireUser(); await deletePageForever(u.id, id); }
export async function findPages(query: string) { const u = await requireUser(); return searchPages(u.id, query); }
