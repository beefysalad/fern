"use client";

import { useEffect, useRef } from "react";
import { focusRefreshDue, rolloverDue } from "@/lib/fern/freshness";
import { useAccountDay } from "./hooks/account";
import { useFern } from "./store";

/**
 * Re-reads the server snapshot when the account day rolls over and when the tab is shown again.
 * Every request goes through requestRefresh(), which the snapshot gate queues while a write or dialog is open.
 */
export function FreshnessSync({ today }: { today: string }) {
  const { requestRefresh } = useFern();
  const { now } = useAccountDay();
  const liveToday = now?.ymd ?? null;
  const minutes = now?.minutes;
  const lastAt = useRef<number | null>(null);

  useEffect(() => {
    const at = Date.now();
    if (rolloverDue({ serverToday: today, liveToday, lastAt: lastAt.current, now: at })) {
      lastAt.current = at;
      requestRefresh();
    }
  }, [today, liveToday, minutes, requestRefresh]);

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
