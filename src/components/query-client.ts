import { QueryClient } from "@tanstack/react-query";

export const QUERY_STALE_MS = 60_000;
export const PREFERENCES_POLL_MS = 5 * 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { staleTime: QUERY_STALE_MS } } });
}
