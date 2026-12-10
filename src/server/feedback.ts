import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { feedbackSchema, firstName, type FeedbackInput } from "@/lib/fern/feedback-input";

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;
export const COMMENT_PAGE = 20;

export type ReviewSummary = { count: number; average: number | null; stars: [number, number, number, number, number]; comments: number };
export type PublicComment = { id: string; rating: number; name: string; message: string; createdAt: string };
export type MyFeedback = { rating: number; message: string; showPublic: boolean };

/** Stands in for the address when the request carried none. */
export const UNKNOWN_ADDRESS = "unknown";
export const hashAddress = (address: string) => createHash("sha256").update(`${process.env.BETTER_AUTH_SECRET ?? ""}:${address}`).digest("hex").slice(0, 32);

/** Saves a rating. A signed-in person has one that later submissions replace; visitors are rate limited by address. Bots that fill the hidden field are silently dropped. */
export async function submitFeedback(input: FeedbackInput, who: { userId: string | null; accountName?: string | null; ipHash: string | null }): Promise<void> {
  const data = feedbackSchema.parse(input);
  if (data.website) return;
  const fields = {
    rating: data.rating, message: data.message ?? null, email: data.email ?? null,
    name: data.name ?? (who.accountName ? firstName(who.accountName) : null),
    showPublic: data.showPublic && !!data.message, ipHash: who.ipHash,
  };
  if (who.userId) {
    await db.feedback.upsert({ where: { userId: who.userId }, create: { userId: who.userId, ...fields }, update: fields });
    return;
  }
  // Visitors with no known address share one allowance, so a missing header never switches the limit off.
  const ipHash = who.ipHash ?? UNKNOWN_ADDRESS;
  await db.$transaction(async (tx) => {
    // Count and insert one at a time per address: without the lock, a burst all counts the same rows and gets in.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"feedback:" + ipHash}))`;
    const recent = await tx.feedback.count({ where: { ipHash, createdAt: { gt: new Date(Date.now() - WINDOW_MS) } } });
    if (recent >= MAX_PER_WINDOW) throw new Error("Too many reviews from here. Please try again later.");
    await tx.feedback.create({ data: { userId: null, ...fields, ipHash } });
  });
}

export async function getReviewSummary(): Promise<ReviewSummary> {
  const [groups, comments] = await Promise.all([
    db.feedback.groupBy({ by: ["rating"], _count: { _all: true } }),
    db.feedback.count({ where: { showPublic: true, hidden: false, message: { not: null } } }),
  ]);
  const stars: ReviewSummary["stars"] = [0, 0, 0, 0, 0];
  for (const g of groups) stars[g.rating - 1] = g._count._all;
  const count = stars.reduce((a, b) => a + b, 0);
  const average = count ? Math.round((stars.reduce((sum, n, i) => sum + n * (i + 1), 0) / count) * 10) / 10 : null;
  return { count, average, stars, comments };
}

/** Newest first. Only comments whose author agreed, minus any the owner hid. Email and account are never included. */
export const COMMENT_FILTERS = ["all", "5", "4", "low"] as const;
export type CommentFilter = (typeof COMMENT_FILTERS)[number];
const ratingWhere = (f: CommentFilter) => (f === "all" ? {} : f === "low" ? { rating: { lte: 3 } } : { rating: Number(f) });

export async function listPublicComments(skip = 0, filter: CommentFilter = "all"): Promise<{ items: PublicComment[]; more: boolean }> {
  const rows = await db.feedback.findMany({
    where: { showPublic: true, hidden: false, message: { not: null }, ...ratingWhere(filter) },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: Math.max(0, skip), take: COMMENT_PAGE + 1,
  });
  return {
    items: rows.slice(0, COMMENT_PAGE).map((r) => ({ id: r.id, rating: r.rating, name: firstName(r.name), message: r.message!, createdAt: r.createdAt.toISOString() })),
    more: rows.length > COMMENT_PAGE,
  };
}

export async function getMyFeedback(userId: string): Promise<MyFeedback | null> {
  const row = await db.feedback.findUnique({ where: { userId } });
  return row ? { rating: row.rating, message: row.message ?? "", showPublic: row.showPublic } : null;
}
