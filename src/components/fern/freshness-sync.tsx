"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { focusRefreshDue, rolloverDue } from "@/lib/fern/freshness";
import { useAccountDay } from "./hooks/account";
import { useFern } from "./store";

/**
 * Re-reads the server snapshot when the account day rolls over and when the tab is shown again.
 * Every request goes through requestRefresh(), which the snapshot gate queues while a write or dialog is open.
 */
export function FreshnessSync({ today }: { today: string }) {
  const { requestRefresh, retryRefresh, appliedToday } = useFern();
  const { now } = useAccountDay();
  const liveToday = now?.ymd ?? null;
  const minutes = now?.minutes;
  const lastAt = useRef<number | null>(null);

  // A navigation can discard an in-flight refresh; ask again if no payload came back.
  const pathname = usePathname();
  useEffect(() => {
    retryRefresh();
  }, [pathname, retryRefresh]);

  // Judge the rollover by the day that was actually applied, not by a payload the gate may have discarded.
  const serverToday = appliedToday || today;
  useEffect(() => {
    const at = Date.now();
    if (rolloverDue({ serverToday, liveToday, lastAt: lastAt.current, now: at })) {
      lastAt.current = at;
      requestRefresh();
    }
  }, [serverToday, liveToday, minutes, requestRefresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const at = Date.now();
      if (!focusRefreshDue({ lastAt: lastAt.current, now: at })) return;
      lastAt.current = at;
      requestRefresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [requestRefresh]);

  return null;
}
