"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getSessionUser } from "@/server/session";
import { COMMENT_FILTERS, getMyFeedback, hashAddress, listPublicComments, submitFeedback } from "@/server/feedback";
import type { FeedbackInput } from "@/lib/fern/feedback-input";

/** Open to visitors without an account, so it uses getSessionUser, which does not redirect. */
export async function sendFeedback(input: FeedbackInput) {
  const user = await getSessionUser();
  const forwarded = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim();
  await submitFeedback(input, { userId: user?.id ?? null, accountName: user?.name, ipHash: forwarded ? hashAddress(forwarded) : null });
}
export async function fetchComments(skip: number, filter: (typeof COMMENT_FILTERS)[number] = "all") {
  return listPublicComments(z.number().int().min(0).max(10_000).parse(skip), z.enum(COMMENT_FILTERS).parse(filter));
}
export async function fetchMyFeedback() {
  const user = await getSessionUser();
  return user ? getMyFeedback(user.id) : null;
}
