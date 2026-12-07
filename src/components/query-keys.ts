import type { QueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";

/** Every key is [domain, userId, ...] so one person's cached data can never answer for another's. */
export const qk = {
  tasks: (userId: string) => ["tasks", userId] as const,
  lists: (userId: string) => ["lists", userId] as const,
  events: (userId: string, range: { from: string; to: string }) => ["events", userId, range.from, range.to] as const,
  reminders: (userId: string) => ["reminders", userId] as const,
  habits: (userId: string) => ["habits", userId] as const,
  money: (userId: string, month: string) => ["money", userId, month] as const,
  pageTree: (userId: string) => ["pages", userId, "tree"] as const,
  page: (userId: string, id: string) => ["pages", userId, "page", id] as const,
  pageTrash: (userId: string) => ["pages", userId, "trash"] as const,
  vault: (userId: string) => ["vault", userId] as const,
  preferences: (userId: string) => ["preferences", userId] as const,
};

/** Cancels in-flight queries, signs out, then drops every cached query, even if sign-out fails. */
export async function signOutAndClear(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries();
  try {
    await authClient.signOut();
  } finally {
    queryClient.clear();
  }
}
