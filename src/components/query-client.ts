import { QueryClient } from "@tanstack/react-query";

export const QUERY_STALE_MS = 60_000;
export const PREFERENCES_POLL_MS = 5 * 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { staleTime: QUERY_STALE_MS } } });
}

/** Writes `data` only when nothing has loaded (or is loading) for `key`; returns whether it wrote. */
export function seedIfEmpty<T>(client: QueryClient, key: readonly unknown[], data: T): boolean {
  const state = client.getQueryState(key);
  if (state && (state.data !== undefined || state.fetchStatus === "fetching")) return false;
  client.setQueryData(key, data);
  return true;
}
