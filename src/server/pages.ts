import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { PAGE_LIMITS, docToPlainText, pageTitleSchema, parsePageDoc, previewOf, type PageBlock } from "@/lib/fern/page-doc";

type Tx = Prisma.TransactionClient;

export type PageRow = { id: string; parentId: string | null; title: string; position: number; pinnedToday: boolean; updatedAt: Date };
export type PageFull = PageRow & { doc: PageBlock[]; revision: number };
export type TrashedPage = { id: string; title: string; deletedAt: Date; pageCount: number };
export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; conflict: true; latest: { title: string; doc: PageBlock[]; revision: number } };

const rowSelect = { id: true, parentId: true, title: true, position: true, pinnedToday: true, updatedAt: true } as const;
const idSchema = z.string().min(1).max(64);
export class PageNotFoundError extends Error {
  constructor() { super("Page not found"); }
}
const notFound = () => new PageNotFoundError();

/** Every structural write takes this lock, so creates, moves, trashes and restores never interleave. */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
  if (!owned.length) throw new Error("User not found");
}

type Node = { id: string; parentId: string | null };
const childrenOf = (nodes: Node[]) => {
  const map = new Map<string | null, string[]>();
  for (const n of nodes) map.set(n.parentId, [...(map.get(n.parentId) ?? []), n.id]);
  return map;
};
/** How many levels the subtree under `id` spans, counting `id` itself as one. */
function levels(id: string, kids: Map<string | null, string[]>): number {
  return 1 + Math.max(0, ...(kids.get(id) ?? []).map((child) => levels(child, kids)));
}
function depthOf(id: string | null, byId: Map<string, Node>): number {
  let depth = 0;
  for (let at = id; at; at = byId.get(at)?.parentId ?? null) if (++depth > PAGE_LIMITS.treeDepth + 2) break;
  return depth;
}
const live = (tx: Tx, userId: string) => tx.page.findMany({ where: { userId, deletedAt: null }, select: { id: true, parentId: true } });

async function renumber(tx: Tx, userId: string, parentId: string | null, orderedIds: string[]) {
  if (!orderedIds.length) return;
  // One statement for the whole list, and ordering alone does not count as editing a page.
  await tx.$executeRaw`
    UPDATE "Page" SET "position" = v.pos
    FROM unnest(${orderedIds}::text[], ${orderedIds.map((_, i) => i)}::int[]) AS v(id, pos)
    WHERE "Page"."id" = v.id AND "Page"."userId" = ${userId} AND "Page"."deletedAt" IS NULL
      AND "Page"."parentId" IS NOT DISTINCT FROM ${parentId}
  `;
}
async function siblings(tx: Tx, userId: string, parentId: string | null, except?: string) {
  const rows = await tx.page.findMany({
    where: { userId, parentId, deletedAt: null, ...(except ? { id: { not: except } } : {}) },
    select: { id: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => r.id);
}

export async function listPageTree(userId: string): Promise<PageRow[]> {
  return db.page.findMany({ where: { userId, deletedAt: null }, select: rowSelect, orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
}

export async function getPage(userId: string, id: string): Promise<PageFull> {
  idSchema.parse(id);
  const page = await db.page.findFirst({ where: { id, userId, deletedAt: null }, select: { ...rowSelect, doc: true, revision: true } });
  if (!page) throw notFound();
  return { ...page, doc: page.doc as PageBlock[] };
}

const createSchema = z.object({ parentId: idSchema.nullish(), title: pageTitleSchema.optional() }).strict();
export async function createPage(userId: string, input: z.input<typeof createSchema> = {}): Promise<{ id: string }> {
  const { parentId = null, title = "" } = createSchema.parse(input);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const all = await live(tx, userId);
    if (all.length >= PAGE_LIMITS.pagesPerAccount) throw new Error("You have reached the page limit");
    if (parentId) {
      const byId = new Map(all.map((n) => [n.id, n]));
      if (!byId.has(parentId)) throw notFound();
      if (depthOf(parentId, byId) + 1 > PAGE_LIMITS.treeDepth) throw new Error("Pages can only go six levels deep");
    }
    const last = await tx.page.aggregate({ where: { userId, parentId, deletedAt: null }, _max: { position: true } });
    return tx.page.create({ data: { userId, parentId, title, position: (last._max.position ?? -1) + 1 }, select: { id: true } });
  });
}

/**
 * Creates a page with its content under the top-level page called parentTitle, creating that parent the first time.
 * One locked transaction, so two saves at once make one parent and a failed save leaves no blank page behind.
 */
export async function createPageUnder(userId: string, parentTitle: string, input: { title: string; doc: unknown }): Promise<{ id: string }> {
  const parentName = pageTitleSchema.parse(parentTitle);
  const title = pageTitleSchema.parse(input.title);
  const doc = parsePageDoc(input.doc);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const rows = await tx.page.findMany({ where: { userId, deletedAt: null }, select: { id: true, parentId: true, title: true } });
    const wanted = parentName.trim().toLowerCase();
    let parentId = rows.find((r) => r.parentId === null && r.title.trim().toLowerCase() === wanted)?.id ?? null;
    if (rows.length + (parentId ? 1 : 2) > PAGE_LIMITS.pagesPerAccount) throw new Error("You have reached the page limit");
    if (!parentId) {
      const top = await tx.page.aggregate({ where: { userId, parentId: null, deletedAt: null }, _max: { position: true } });
      parentId = (await tx.page.create({ data: { userId, parentId: null, title: parentName, position: (top._max.position ?? -1) + 1 }, select: { id: true } })).id;
    }
    const last = await tx.page.aggregate({ where: { userId, parentId, deletedAt: null }, _max: { position: true } });
    return tx.page.create({
      data: { userId, parentId, title, position: (last._max.position ?? -1) + 1, doc: doc as unknown as Prisma.InputJsonValue, plainText: docToPlainText(doc) },
      select: { id: true },
    });
  });
}

const saveSchema = z.object({
  title: pageTitleSchema.optional(),
  doc: z.unknown().optional(),
  baseRevision: z.number().int().min(1),
  saveId: z.string().min(1).max(64),
}).strict();

/** Saves a title and/or document if the caller saw the current revision. Never overwrites a newer save. */
export async function savePage(userId: string, id: string, input: z.input<typeof saveSchema>): Promise<SaveResult> {
  idSchema.parse(id);
  const { title, doc, baseRevision, saveId } = saveSchema.parse(input);
  if (title === undefined && doc === undefined) throw new Error("Nothing to save");
  const parsed = doc === undefined ? undefined : parsePageDoc(doc);
  const result = await db.page.updateMany({
    where: { id, userId, deletedAt: null, revision: baseRevision },
    data: {
      ...(title === undefined ? {} : { title }),
      ...(parsed === undefined ? {} : { doc: parsed as unknown as Prisma.InputJsonValue, plainText: docToPlainText(parsed) }),
      revision: { increment: 1 }, lastSaveId: saveId,
    },
  });
  if (result.count === 1) return { ok: true, revision: baseRevision + 1 };
  const current = await db.page.findFirst({ where: { id, userId, deletedAt: null }, select: { title: true, doc: true, revision: true, lastSaveId: true } });
  if (!current) throw notFound();
  // The same save arriving twice (the first reply was lost) is a success, not a conflict.
  if (current.lastSaveId === saveId) return { ok: true, revision: current.revision };
  return { ok: false, conflict: true, latest: { title: current.title, doc: current.doc as PageBlock[], revision: current.revision } };
}

const moveSchema = z.object({ parentId: idSchema.nullable(), position: z.number().int().min(0).max(1_000_000) }).strict();
export async function movePage(userId: string, id: string, input: z.input<typeof moveSchema>): Promise<void> {
  idSchema.parse(id);
  const { parentId, position } = moveSchema.parse(input);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const all = await live(tx, userId);
    const byId = new Map(all.map((n) => [n.id, n]));
    const page = byId.get(id);
    if (!page) throw notFound();
    if (parentId && !byId.has(parentId)) throw notFound();
    const kids = childrenOf(all);
    for (let at = parentId; at; at = byId.get(at)?.parentId ?? null) if (at === id) throw new Error("A page cannot go inside itself");
    if (depthOf(parentId, byId) + levels(id, kids) > PAGE_LIMITS.treeDepth) throw new Error("Pages can only go six levels deep");
    const target = await siblings(tx, userId, parentId, id);
    const index = Math.min(position, target.length);
    // Moving a page is not editing it, so "last edited" stays put.
    await tx.$executeRaw`UPDATE "Page" SET "parentId" = ${parentId} WHERE "id" = ${id} AND "userId" = ${userId} AND "deletedAt" IS NULL`;
    await renumber(tx, userId, parentId, [...target.slice(0, index), id, ...target.slice(index)]);
    if (page.parentId !== parentId) await renumber(tx, userId, page.parentId, await siblings(tx, userId, page.parentId));
  });
}

/** Sets the order of one parent's children. `ids` must be exactly those children. */
export async function reorderPages(userId: string, parentId: string | null, ids: string[]): Promise<void> {
  z.array(idSchema).max(PAGE_LIMITS.pagesPerAccount).parse(ids);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const current = await siblings(tx, userId, parentId);
    if (ids.length !== current.length || new Set(ids).size !== ids.length || current.some((id) => !ids.includes(id))) throw new Error("Invalid page order");
    await renumber(tx, userId, parentId, ids);
  });
}

export async function pinPage(userId: string, id: string, pinned: boolean): Promise<void> {
  idSchema.parse(id);
  const value = z.boolean().parse(pinned);
  // Pinning is not an edit, so "last edited" stays put.
  const count = await db.$executeRaw`UPDATE "Page" SET "pinnedToday" = ${value} WHERE "id" = ${id} AND "userId" = ${userId} AND "deletedAt" IS NULL`;
  if (count !== 1) throw notFound();
}

/** Moves a page and everything inside it to the trash. */
export async function trashPage(userId: string, id: string): Promise<void> {
  idSchema.parse(id);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const all = await live(tx, userId);
    const page = all.find((n) => n.id === id);
    if (!page) throw notFound();
    const kids = childrenOf(all);
    const branch: string[] = [], queue = [id];
    for (let next = queue.shift(); next; next = queue.shift()) { branch.push(next); queue.push(...(kids.get(next) ?? [])); }
    await tx.$executeRaw`UPDATE "Page" SET "deletedAt" = now(), "trashRootId" = ${id} WHERE "userId" = ${userId} AND "id" = ANY(${branch}::text[]) AND "deletedAt" IS NULL`;
    await renumber(tx, userId, page.parentId, await siblings(tx, userId, page.parentId));
  });
}

export async function listTrash(userId: string): Promise<TrashedPage[]> {
  const rows = await db.$queryRaw<{ id: string; title: string; deletedAt: Date; pageCount: bigint }[]>`
    SELECT r."id", r."title", r."deletedAt", COUNT(b."id") AS "pageCount"
    FROM "Page" r JOIN "Page" b ON b."trashRootId" = r."id" AND b."userId" = r."userId"
    WHERE r."userId" = ${userId} AND r."trashRootId" = r."id"
    GROUP BY r."id" ORDER BY r."deletedAt" DESC, r."id"
  `;
  return rows.map((row) => ({ ...row, pageCount: Number(row.pageCount) }));
}

/** Brings a trashed branch back under its old parent, or at the top level if that parent is gone or it would go too deep. */
export async function restorePage(userId: string, id: string): Promise<void> {
  idSchema.parse(id);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const root = await tx.page.findFirst({ where: { id, userId, trashRootId: id }, select: { parentId: true } });
    if (!root) throw notFound();
    const branch = await tx.page.findMany({ where: { userId, trashRootId: id }, select: { id: true, parentId: true } });
    const all = await live(tx, userId);
    if (all.length + branch.length > PAGE_LIMITS.pagesPerAccount) throw new Error("Restoring this would pass the page limit");
    const byId = new Map(all.map((n) => [n.id, n]));
    let parentId = root.parentId && byId.has(root.parentId) ? root.parentId : null;
    if (depthOf(parentId, byId) + levels(id, childrenOf(branch)) > PAGE_LIMITS.treeDepth) parentId = null;
    const last = await tx.page.aggregate({ where: { userId, parentId, deletedAt: null }, _max: { position: true } });
    const position = (last._max.position ?? -1) + 1;
    await tx.$executeRaw`UPDATE "Page" SET "deletedAt" = NULL, "trashRootId" = NULL WHERE "userId" = ${userId} AND "trashRootId" = ${id}`;
    await tx.$executeRaw`UPDATE "Page" SET "parentId" = ${parentId}, "position" = ${position} WHERE "id" = ${id} AND "userId" = ${userId}`;
  });
}

/** Removes a trashed branch for good. */
export async function deletePageForever(userId: string, id: string): Promise<void> {
  idSchema.parse(id);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const root = await tx.page.findFirst({ where: { id, userId, trashRootId: id }, select: { id: true } });
    if (!root) throw notFound();
    // A page trashed on its own earlier keeps its own Trash entry: lift it out so deleting this branch does not take it too.
    const branch = await tx.page.findMany({ where: { userId, trashRootId: id }, select: { id: true } });
    await tx.page.updateMany({ where: { userId, parentId: { in: branch.map((p) => p.id) }, trashRootId: { not: id }, NOT: { trashRootId: null } }, data: { parentId: null } });
    const result = await tx.page.deleteMany({ where: { id, userId, trashRootId: id } });
    if (result.count !== 1) throw notFound();
  });
}

export type PageHit = { id: string; parentId: string | null; title: string; preview: string };
/** `skip` and `take` page through the hits (20 at a time unless asked for more, at most 50), so every match can be reached. */
export async function searchPages(userId: string, query: string, { skip = 0, take = 20 }: { skip?: number; take?: number } = {}): Promise<PageHit[]> {
  const q = z.string().trim().min(1).max(100).parse(query);
  const rows = await db.page.findMany({
    where: { userId, deletedAt: null, OR: [{ title: { contains: q, mode: "insensitive" } }, { plainText: { contains: q, mode: "insensitive" } }] },
    select: { id: true, parentId: true, title: true, plainText: true }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: Math.max(0, Math.floor(skip)), take: Math.min(50, Math.max(1, Math.floor(take))),
  });
  return rows.map(({ plainText, ...row }) => ({ ...row, preview: previewOf(plainText) }));
}
