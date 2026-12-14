import type { QueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { clearAllDrafts } from "@/lib/fern/page-drafts";
import { announceLock } from "@/lib/fern/passwords/session";

/** Every key is [domain, userId, ...] so one person's cached data can never answer for another's. */
export const qk = {
  tasks: (userId: string) => ["tasks", userId] as const,
  lists: (userId: string) => ["lists", userId] as const,
  events: (userId: string, range: { from: string; to: string }) => ["events", userId, range.from, range.to] as const,
  reminders: (userId: string) => ["reminders", userId] as const,
  habits: (userId: string) => ["habits", userId] as const,
  sleep: (userId: string) => ["sleep", userId] as const,
  flow: (userId: string) => ["flow", userId] as const,
  money: (userId: string, month: string) => ["money", userId, month] as const,
  pageTree: (userId: string) => ["pages", userId, "tree"] as const,
  page: (userId: string, id: string) => ["pages", userId, "page", id] as const,
  pageTrash: (userId: string) => ["pages", userId, "trash"] as const,
  briefings: (userId: string) => ["briefings", userId] as const,
  vault: (userId: string) => ["vault", userId] as const,
  preferences: (userId: string) => ["preferences", userId] as const,
  tokens: (userId: string) => ["tokens", userId] as const,
  grants: (userId: string) => ["grants", userId] as const,
};

/**
 * Cancels in-flight queries, signs out, then drops every cached query, even if sign-out fails.
 * Rejects when the server did not confirm the sign-out (the client reports that as `error`, not a throw).
 * Page drafts in this browser are removed only once signed out, so a failed attempt never loses unsaved text.
 * Passwords lock first, in every tab, whether or not the sign-out then succeeds.
 */
export async function signOutAndClear(queryClient: QueryClient): Promise<void> {
  announceLock();
  await queryClient.cancelQueries();
  try {
    const result = await authClient.signOut();
    if (result?.error) throw new Error(result.error.message || "Sign-out failed");
    if (typeof localStorage !== "undefined") clearAllDrafts(localStorage);
  } finally {
    queryClient.clear();
  }
}
