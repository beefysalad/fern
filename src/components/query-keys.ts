import type { QueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { clearAllDrafts, draftsFingerprint, type DraftStore } from "@/lib/fern/page-drafts";
import { announceLock } from "@/lib/fern/passwords/session";
import { clearSetups } from "@/lib/fern/board-view";
import { clearTicketDrafts, ticketDraftsFingerprint } from "@/lib/fern/ticket-drafts";
import { clearHomes, homeStore } from "@/lib/fern/virtual-home-store";

/** Every key is [domain, userId, ...] so one person's cached data can never answer for another's. */
export const qk = {
  reminders: (userId: string) => ["reminders", userId] as const,
  earned: (userId: string) => ["earned", userId] as const,
  habits: (userId: string) => ["habits", userId] as const,
  sleep: (userId: string) => ["sleep", userId] as const,
  flow: (userId: string) => ["flow", userId] as const,
  money: (userId: string, month: string) => ["money", userId, month] as const,
  pageTree: (userId: string) => ["pages", userId, "tree"] as const,
  page: (userId: string, id: string) => ["pages", userId, "page", id] as const,
  pageTrash: (userId: string) => ["pages", userId, "trash"] as const,
  briefings: (userId: string) => ["briefings", userId] as const,
  projects: (userId: string) => ["projects", userId] as const,
  tickets: (userId: string, key: string) => ["tickets", userId, "list", key] as const,
  ticket: (userId: string, key: string, number: number) => ["tickets", userId, "one", key, number] as const,
  ticketsToday: (userId: string) => ["tickets", userId, "today"] as const,
  ticketsDoing: (userId: string) => ["tickets", userId, "doing"] as const,
  github: (userId: string) => ["github", userId] as const,
  /** What plays on Spotify. */
  listening: (userId: string) => ["listening", userId] as const,
  /** The assistants in Virtual Home. Dropped when one is disconnected, so it is gone at once. */
  helpers: (userId: string) => ["helpers", userId] as const,
  /** What was read from GitHub: repositories and issues. */
  githubRead: (userId: string) => ["github", userId, "read"] as const,
  vault: (userId: string) => ["vault", userId] as const,
  preferences: (userId: string) => ["preferences", userId] as const,
  tokens: (userId: string) => ["tokens", userId] as const,
  grants: (userId: string) => ["grants", userId] as const,
};

/** Describes the unsaved page and ticket text in this browser, which signing out removes; empty when there is none. */
export const unsavedTextPrint = (store: DraftStore): string =>
  [draftsFingerprint(store), ticketDraftsFingerprint(store)].filter(Boolean).join("|");

/**
 * Cancels in-flight queries, signs out, then drops every cached query, even if sign-out fails.
 * Rejects when the server did not confirm the sign-out (the client reports that as `error`, not a throw).
 * Page drafts and ticket text in this browser are removed only once signed out, so a failed attempt never loses unsaved text.
 * Passwords lock first, in every tab, whether or not the sign-out then succeeds.
 */
export async function signOutAndClear(queryClient: QueryClient): Promise<void> {
  announceLock();
  await queryClient.cancelQueries();
  try {
    const result = await authClient.signOut();
    if (result?.error) throw new Error(result.error.message || "Sign-out failed");
    const store = homeStore();
    clearAllDrafts(store);
    clearTicketDrafts(store);
    clearSetups(store);
    clearHomes(store);
  } finally {
    queryClient.clear();
  }
}
