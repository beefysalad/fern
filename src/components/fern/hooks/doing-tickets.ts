"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchDoingTickets } from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { useAccountDay } from "./account";
import { readBetweenWrites } from "./project-writes";

/** The tickets being worked on now. Read again on every visit, because an assistant can move them too. */
export function useDoingTickets(on: boolean) {
  const { userId } = useAccountDay();
  return useQuery({
    queryKey: qk.ticketsDoing(userId),
    queryFn: readBetweenWrites(async () => {
      const result = await fetchDoingTickets();
      if (!result.ok) throw new Error("Could not read the tickets in Doing");
      return result.tickets;
    }),
    enabled: !!userId && on,
    staleTime: 0,
  });
}
