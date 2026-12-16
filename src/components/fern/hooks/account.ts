"use client";

import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { todayIn, utcToZoned } from "@/lib/fern/dates";
import { wallMinutes } from "@/lib/fern/reminders";
import { fetchAccountPreferences } from "@/app/actions/account-preferences";
import { qk } from "@/components/query-keys";
import { PREFERENCES_POLL_MS } from "@/components/query-client";

function subscribeClock(change: () => void) {
  const timer = setInterval(change, 30_000);
  return () => clearInterval(timer);
}

/** All domain queries use the authenticated identity and the saved account zone. */
export function useAccountDay() {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? "";
  const preferences = useQuery({ queryKey: qk.preferences(userId), queryFn: fetchAccountPreferences, enabled: !!userId, refetchInterval: PREFERENCES_POLL_MS });
  const minute = useSyncExternalStore(subscribeClock, () => Math.floor(Date.now() / 60_000), () => 0);
  const today = preferences.data ? todayIn(preferences.data.timeZone, new Date(minute * 60_000)) : null;
  // The person's own clock: today's date and the minute of the day in their saved zone.
  const zoned = preferences.data ? utcToZoned(new Date(minute * 60_000), preferences.data.timeZone) : null;
  const now = zoned ? { ymd: zoned.ymd, minutes: zoned.minutes, wall: wallMinutes(zoned.ymd, zoned.minutes) } : null;
  return { userId, today, now, preferences };
}
