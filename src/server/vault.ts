import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { VAULT_LIMITS, hasNul, parseStoredWatchLinks, posterUrl, urlKey as canonicalUrlKey, watchLinksSchema, withDefaultLink, type VaultItemView, type VaultKind, type WatchLink } from "@/lib/fern/vault";

type Tx = Prisma.TransactionClient;
export type CreateVaultInput = {
  kind: VaultKind; title: string; url?: string; urlKey?: string; sourceHost?: string;
  tmdbId?: number; year?: number; lengthMins?: number | null; posterPath?: string; imageUrl?: string; watchLinks?: WatchLink[];
};
export type CreateResult = { status: "created"; item: VaultItemView }
  | { status: "duplicate"; item: VaultItemView; restored: boolean }
  | { status: "full" };

export class VaultNotFoundError extends Error {
  constructor() { super("Vault item not found"); }
}
/** A TMDB title keeps the kind TMDB gave it. */
export class VaultKindLockedError extends Error {
  constructor() { super("Cannot change kind on a TMDB item"); this.name = "VaultKindLockedError"; }
}
export type VaultDuplicateKey = { urlKey: string } | { kind: "MOVIE" | "SERIES"; tmdbId: number };
type DuplicateResult = Extract<CreateResult, { status: "duplicate" }>;

const kindSchema = z.enum(["MOVIE", "SERIES", "VIDEO", "ARTICLE"]);
const titleMessage = "Title must be 1 to 200 characters";
const titleSchema = z.string().trim().min(1, titleMessage).max(VAULT_LIMITS.title, titleMessage)
  .refine((title) => !hasNul(title), "Title must not contain NUL characters");
const lengthMessage = "Length must be a whole number from 1 to 1440";
const lengthSchema = z.number().int(lengthMessage).min(VAULT_LIMITS.lengthMin, lengthMessage).max(VAULT_LIMITS.lengthMax, lengthMessage).nullable();
const idSchema = z.string().min(1).max(64);
const urlSchema = z.string().max(VAULT_LIMITS.url, "URL must be at most 2000 characters").refine(
  (value) => canonicalUrlKey(value) !== null, "URL must be a valid HTTP or HTTPS URL without credentials",
);
const createSchema = z.object({
  kind: kindSchema,
  title: titleSchema,
  url: urlSchema.optional(),
  urlKey: z.string().min(1, "URL key must not be empty").max(VAULT_LIMITS.url, "URL key must be at most 2000 characters").optional(),
  sourceHost: z.string().min(1).max(253).optional(),
  tmdbId: z.number().int().positive().max(2_147_483_647).optional(),
  year: z.number().int().min(1).max(9999).optional(),
  lengthMins: lengthSchema.optional(),
  posterPath: z.string().refine((path) => posterUrl(path, "w185") !== null, "Invalid poster path").optional(),
  imageUrl: z.string().max(VAULT_LIMITS.url).refine((value) => {
    try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; }
    catch { return false; }
  }, "Image URL must be HTTPS without credentials").optional(),
  watchLinks: watchLinksSchema.optional(),
}).strict().superRefine((input, ctx) => {
  if (input.urlKey !== undefined && (!input.url || canonicalUrlKey(input.url) !== input.urlKey)) {
    ctx.addIssue({ code: "custom", path: ["urlKey"], message: "URL key must match a valid URL" });
  }
});
const noteSchema = z.string().trim().max(VAULT_LIMITS.note, `Note must be at most ${VAULT_LIMITS.note} characters`)
  .refine((note) => !hasNul(note), "Note must not contain NUL characters").nullable();
const progressSchema = z.number().int().min(1).max(VAULT_LIMITS.progressMax).nullable();
const patchSchema = z.object({
  title: titleSchema.optional(), lengthMins: lengthSchema.optional(), kind: kindSchema.optional(),
  note: noteSchema.optional(), favorite: z.boolean().optional(), watching: z.boolean().optional(),
  season: progressSchema.optional(), episode: progressSchema.optional(), watchLinks: watchLinksSchema.optional(),
}).strict()
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), "No Vault fields to update");

const itemSelect = {
  id: true, kind: true, title: true, url: true, sourceHost: true, tmdbId: true,
  year: true, lengthMins: true, posterPath: true, imageUrl: true, note: true, favorite: true, startedAt: true,
  season: true, episode: true, watchLinks: true, doneAt: true, createdAt: true,
} as const;
type ItemRow = Prisma.VaultItemGetPayload<{ select: typeof itemSelect }>;
const toView = (row: ItemRow): VaultItemView => ({
  ...row, watchLinks: parseStoredWatchLinks(row.watchLinks), startedAt: row.startedAt?.toISOString() ?? null, doneAt: row.doneAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
});

/** Serialize account writes, including the duplicate lookup and cap check. */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
  if (!owned.length) throw new Error("User not found");
}
async function ownedItem(tx: Tx, userId: string, id: string): Promise<ItemRow> {
  const row = await tx.vaultItem.findFirst({ where: { userId, id }, select: itemSelect });
  if (!row) throw new VaultNotFoundError();
  return row;
}

export async function listVault(userId: string): Promise<VaultItemView[]> {
  const rows = await db.vaultItem.findMany({ where: { userId }, select: itemSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return rows.map(toView);
}

/** Finds the oldest item matching any key and moves it back from Finished. Runs under the user lock. */
async function restoreDuplicate(tx: Tx, userId: string, keys: Prisma.VaultItemWhereInput[]): Promise<DuplicateResult | null> {
  if (!keys.length) return null;
  const existing = await tx.vaultItem.findFirst({ where: { userId, OR: keys }, select: itemSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!existing) return null;
  const restored = existing.doneAt !== null;
  const row = restored ? await tx.vaultItem.update({ where: { id: existing.id, userId }, data: { doneAt: null }, select: itemSelect }) : existing;
  return { status: "duplicate", item: toView(row), restored };
}

/**
 * The intake's early exit: an existing match comes back as a duplicate (restored if finished),
 * under the same lock as createVaultItem. Null means "no match yet"; it never creates anything.
 */
export async function findOrRestoreVaultDuplicate(userId: string, key: VaultDuplicateKey): Promise<DuplicateResult | null> {
  const where: Prisma.VaultItemWhereInput = "urlKey" in key
    ? { urlKey: z.string().min(1).max(VAULT_LIMITS.url).parse(key.urlKey) }
    : { kind: z.enum(["MOVIE", "SERIES"]).parse(key.kind), tmdbId: z.number().int().positive().max(2_147_483_647).parse(key.tmdbId) };
  return db.$transaction(async (tx) => { await lockUser(tx, userId); return restoreDuplicate(tx, userId, [where]); });
}

export async function createVaultItem(userId: string, input: CreateVaultInput): Promise<CreateResult> {
  const parsed = createSchema.parse(input);
  const data = { ...parsed, userId, urlKey: parsed.url ? canonicalUrlKey(parsed.url)! : undefined };
  const keys: Prisma.VaultItemWhereInput[] = [];
  if (data.tmdbId !== undefined) keys.push({ kind: data.kind, tmdbId: data.tmdbId });
  if (data.urlKey !== undefined) keys.push({ urlKey: data.urlKey });
  const duplicate = (tx: Tx) => restoreDuplicate(tx, userId, keys);
  try {
    return await db.$transaction(async (tx): Promise<CreateResult> => {
      await lockUser(tx, userId);
      const found = await duplicate(tx);
      if (found) return found;
      if (await tx.vaultItem.count({ where: { userId } }) >= VAULT_LIMITS.items) return { status: "full" };
      return { status: "created", item: toView(await tx.vaultItem.create({ data, select: itemSelect })) };
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    // A failed PostgreSQL transaction must end before we re-read the winner.
    const found = await db.$transaction(async (tx) => { await lockUser(tx, userId); return duplicate(tx); });
    if (!found) throw error;
    return found;
  }
}

export async function setVaultDone(userId: string, id: string, done: boolean): Promise<VaultItemView> {
  idSchema.parse(id);
  z.boolean().parse(done);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const item = await ownedItem(tx, userId, id);
    return toView(await tx.vaultItem.update({ where: { id, userId }, data: { doneAt: done ? item.doneAt ?? new Date() : null }, select: itemSelect }));
  });
}

export type VaultPatch = {
  title?: string; lengthMins?: number | null; kind?: VaultKind;
  note?: string | null; favorite?: boolean; watching?: boolean; season?: number | null; episode?: number | null;
  /** Replaces the whole list; an empty list clears it, and leaving it out keeps what is there. */
  watchLinks?: WatchLink[];
};

export async function updateVaultItem(userId: string, id: string, patch: VaultPatch): Promise<VaultItemView> {
  idSchema.parse(id);
  const { watching, note, ...rest } = patchSchema.parse(patch);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const item = await ownedItem(tx, userId, id);
    if (item.tmdbId !== null && rest.kind !== undefined && rest.kind !== item.kind) throw new VaultKindLockedError();
    const data: Prisma.VaultItemUpdateInput = { ...rest };
    // An empty note is no note.
    if (note !== undefined) data.note = note === "" ? null : note;
    // Only a series can be watched, and progress only makes sense on one.
    const kind = rest.kind ?? item.kind;
    if (watching !== undefined) data.startedAt = watching && kind === "SERIES" ? item.startedAt ?? new Date() : null;
    if (kind !== "SERIES") { data.startedAt = null; data.season = null; data.episode = null; }
    return toView(await tx.vaultItem.update({ where: { id, userId }, data, select: itemSelect }));
  });
}

/**
 * Sets or clears the default watch link in one locked transaction, so a quick edit never overwrites a change to another link.
 * An invalid address throws a ZodError; an item that is not the person's throws VaultNotFoundError.
 */
export async function setDefaultWatchLink(userId: string, id: string, url: string | null): Promise<VaultItemView> {
  idSchema.parse(id);
  z.string().nullable().parse(url);
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const item = await ownedItem(tx, userId, id);
    const watchLinks = withDefaultLink(parseStoredWatchLinks(item.watchLinks), url);
    return toView(await tx.vaultItem.update({ where: { id, userId }, data: { watchLinks }, select: itemSelect }));
  });
}

export async function deleteVaultItem(userId: string, id: string): Promise<void> {
  idSchema.parse(id);
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    await ownedItem(tx, userId, id);
    await tx.vaultItem.delete({ where: { id, userId } });
  });
}
