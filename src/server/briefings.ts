import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import {
  BRIEFING_LIMITS, briefingInputSchema, firstFutureItemDate, slotFor,
  type BriefingInput, type BriefingKind, type BriefingSection, type BriefingView,
} from "@/lib/fern/briefing";
import { addDays, diffDays, fromDbDate, todayIn, toDbDate } from "@/lib/fern/dates";
import { listOAuthGrants } from "@/server/oauth-grants";

type Tx = Prisma.TransactionClient;

export class BriefingNotFoundError extends Error {
  constructor() { super("Briefing not found"); this.name = "BriefingNotFoundError"; }
}
export class BriefingLimitError extends Error {
  constructor() { super("You have reached the briefing limit"); this.name = "BriefingLimitError"; }
}

const rowSelect = {
  id: true, kind: true, forDate: true, title: true, summary: true, sections: true, sources: true,
  dismissedAt: true, taskedItems: true, handledItems: true, createdAt: true, updatedAt: true,
} as const;
type Row = Prisma.BriefingGetPayload<{ select: typeof rowSelect }>;

const toView = (row: Row): BriefingView => ({
  id: row.id,
  kind: row.kind as BriefingKind,
  forDate: fromDbDate(row.forDate),
  title: row.title,
  summary: row.summary,
  sections: row.sections as unknown as BriefingSection[],
  sources: row.sources,
  dismissed: row.dismissedAt !== null,
  dismissedAt: row.dismissedAt?.toISOString() ?? null,
  taskedItems: row.taskedItems,
  handledItems: row.handledItems,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** Serialize a user's writes, so the cap check and the upsert cannot race. */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  const owned = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
  if (!owned.length) throw new Error("User not found");
}

async function ownedRow(tx: Tx, userId: string, id: string): Promise<Row> {
  const row = await tx.briefing.findFirst({ where: { userId, id }, select: rowSelect });
  if (!row) throw new BriefingNotFoundError();
  return row;
}

/** Ids are made here, never taken from the assistant. */
function withIds(sections: BriefingInput["sections"]): BriefingSection[] {
  return sections.map((section) => ({
    id: randomUUID(), heading: section.heading, group: section.group,
    items: section.items.map((item) => ({ id: randomUUID(), ...item })),
  }));
}

/**
 * Creates the briefing, or replaces the one in the same daily/weekly slot (text new, dismissal and added-task marks
 * cleared). Briefings with a forDate older than 30 days go on every save, never on a read.
 */
export async function saveBriefing(userId: string, input: BriefingInput, today: string): Promise<{ id: string; replaced: boolean }> {
  const parsed = briefingInputSchema.parse(input);
  const forDate = parsed.forDate ?? today;
  if (diffDays(forDate, today) > 0) throw new Error("Date must not be in the future");
  if (diffDays(forDate, today) < -BRIEFING_LIMITS.keepDays) throw new Error(`Date must not be older than ${BRIEFING_LIMITS.keepDays} days`);
  const future = firstFutureItemDate(parsed.sections, today);
  if (future) throw new Error(`Item date ${future} is in the future`);
  const slot = slotFor(parsed.kind, forDate);
  const data = {
    kind: parsed.kind, forDate: toDbDate(forDate), title: parsed.title, summary: parsed.summary,
    sections: withIds(parsed.sections) as unknown as Prisma.InputJsonValue, sources: parsed.sources,
    dismissedAt: null, taskedItems: [] as string[], handledItems: [] as string[],
  };
  const write = () => db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    await tx.briefing.deleteMany({ where: { userId, forDate: { lt: toDbDate(addDays(today, -BRIEFING_LIMITS.keepDays)) } } });
    const existing = await tx.briefing.findUnique({ where: { userId_slot: { userId, slot } }, select: { id: true } });
    if (!existing && await tx.briefing.count({ where: { userId } }) >= BRIEFING_LIMITS.perUser) throw new BriefingLimitError();
    const row = existing
      ? await tx.briefing.update({ where: { id: existing.id }, data, select: { id: true } })
      : await tx.briefing.create({ data: { ...data, userId, slot }, select: { id: true } });
    return { id: row.id, replaced: existing !== null };
  });
  try {
    return await write();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    // A failed PostgreSQL transaction must end before we re-read the winner; the retry now finds the row and replaces it.
    return write();
  }
}

/** A briefing past its 30 days is never returned, even if no save has pruned it yet. One spare day covers zone differences. */
const readableFrom = () => toDbDate(addDays(todayIn("UTC"), -(BRIEFING_LIMITS.keepDays + 1)));

export async function listBriefings(userId: string): Promise<BriefingView[]> {
  const rows = await db.briefing.findMany({ where: { userId, forDate: { gte: readableFrom() } }, select: rowSelect, orderBy: [{ forDate: "desc" }, { updatedAt: "desc" }] });
  return rows.map(toView);
}

export async function getBriefing(userId: string, filter: { kind?: BriefingKind; forDate?: string }): Promise<BriefingView | null> {
  const row = await db.briefing.findFirst({
    where: { userId, forDate: { gte: readableFrom() }, ...(filter.kind ? { kind: filter.kind } : {}), ...(filter.forDate ? { AND: [{ forDate: toDbDate(filter.forDate) }] } : {}) },
    select: rowSelect,
    orderBy: [{ forDate: "desc" }, { updatedAt: "desc" }],
  });
  return row ? toView(row) : null;
}

/** Hides the briefing for the day it is pressed. Pressing it again on a later day hides it for that day. */
export async function dismissBriefing(userId: string, id: string): Promise<BriefingView> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const row = await ownedRow(tx, userId, id);
    // Hiding or adding a task is the person's doing: updatedAt stays the time the assistant wrote the briefing.
    return toView(await tx.briefing.update({ where: { id, userId }, data: { dismissedAt: new Date(), updatedAt: row.updatedAt }, select: rowSelect }));
  });
}

/**
 * Claims an item for a task, once. claimed is false when the item is not in the briefing or was already claimed
 * (for example from another tab), so only one caller goes on to create the task.
 */
export async function claimItem(userId: string, id: string, itemId: string): Promise<{ claimed: boolean; briefing: BriefingView }> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const row = await ownedRow(tx, userId, id);
    const known = (row.sections as unknown as BriefingSection[]).some((section) => section.items.some((item) => item.id === itemId));
    if (!known || row.taskedItems.includes(itemId)) return { claimed: false, briefing: toView(row) };
    const next = await tx.briefing.update({ where: { id, userId }, data: { taskedItems: [...row.taskedItems, itemId], updatedAt: row.updatedAt }, select: rowSelect });
    return { claimed: true, briefing: toView(next) };
  });
}

/** Marks an item handled, or takes the mark off. An item that is not in the briefing changes nothing. */
export async function setItemHandled(userId: string, id: string, itemId: string, handled: boolean): Promise<BriefingView> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const row = await ownedRow(tx, userId, id);
    const known = (row.sections as unknown as BriefingSection[]).some((section) => section.items.some((item) => item.id === itemId));
    if (!known || row.handledItems.includes(itemId) === handled) return toView(row);
    const handledItems = handled ? [...row.handledItems, itemId] : row.handledItems.filter((x) => x !== itemId);
    return toView(await tx.briefing.update({ where: { id, userId }, data: { handledItems, updatedAt: row.updatedAt }, select: rowSelect }));
  });
}

/** Undoes a claim when the task could not be created, so the item can be added again. */
export async function releaseItem(userId: string, id: string, itemId: string): Promise<BriefingView> {
  return db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const row = await ownedRow(tx, userId, id);
    if (!row.taskedItems.includes(itemId)) return toView(row);
    return toView(await tx.briefing.update({
      where: { id, userId }, data: { taskedItems: row.taskedItems.filter((x) => x !== itemId), updatedAt: row.updatedAt }, select: rowSelect,
    }));
  });
}

export async function deleteBriefing(userId: string, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    await ownedRow(tx, userId, id);
    await tx.briefing.delete({ where: { id, userId } });
  });
}

/** True when the user has a live API token or at least one OAuth grant, so Today can invite a first briefing. */
export async function hasAssistantConnected(userId: string): Promise<boolean> {
  const now = new Date();
  const tokens = await db.apiToken.count({ where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } });
  if (tokens > 0) return true;
  return (await listOAuthGrants(userId)).length > 0;
}
