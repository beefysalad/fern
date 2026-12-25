"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchEarned } from "@/app/actions/earned";
import { qk } from "@/components/query-keys";
import { useAccountDay } from "./account";

/** Cups and finished epics. Read again on every visit, because habits and tickets change elsewhere. */
export function useEarned(on: boolean) {
  const { userId, today } = useAccountDay();
  return useQuery({ queryKey: [...qk.earned(userId), today], queryFn: () => fetchEarned(today!), enabled: on && !!userId && !!today, staleTime: 0 });
}
