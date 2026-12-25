"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchHelpers } from "@/app/actions/helpers";
import { qk } from "@/components/query-keys";
import { useAccountDay } from "./account";
import { useCoarseNow } from "./flow";

/** The person's assistants, read again every minute, and the time on the server's clock. */
export function useHelpers() {
  const { userId } = useAccountDay();
  const query = useQuery({
    queryKey: qk.helpers(userId),
    // The middle of the request, so the round trip doesn't skew the clock.
    queryFn: async () => { const sent = Date.now(), read = await fetchHelpers(); return { ...read, offsetMs: Date.parse(read.now) - (sent + Date.now()) / 2 }; },
    enabled: !!userId,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  return { helpers: query.data?.helpers, isError: query.isError, now: useCoarseNow(query.data?.offsetMs ?? 0) };
}
