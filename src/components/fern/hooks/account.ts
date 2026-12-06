"use client";

import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { todayIn } from "@/lib/fern/dates";
import { fetchAccountPreferences } from "@/app/actions/account-preferences";
import { qk } from "@/components/query-keys";

function subscribeClock(change: () => void) {
  const timer = setInterval(change, 30_000);
  return () => clearInterval(timer);
}

/** All domain queries use the authenticated identity and the saved account zone. */
export function useAccountDay() {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "";
  const preferences = useQuery({ queryKey: qk.preferences(userId), queryFn: fetchAccountPreferences, enabled: !!userId, refetchInterval: 60_000 });
  const minute = useSyncExternalStore(subscribeClock, () => Math.floor(Date.now() / 60_000), () => 0);
  const today = preferences.data ? todayIn(preferences.data.timeZone, new Date(minute * 60_000)) : null;
  return { userId, today, preferences };
}
