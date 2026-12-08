"use client";

import { useEffect, useRef } from "react";
import { pingActivity } from "@/app/actions/sleep";

const EVERY_MS = 10 * 60_000;

/** Whether to tell the server Fern is in use: only from a visible tab, and at most once every 10 minutes. */
export function shouldPing(lastPingAt: number | null, now: number, visible: boolean): boolean {
  return visible && (lastPingAt === null || now - lastPingAt >= EVERY_MS);
}

/**
 * Notes now and then that Fern is open, so the morning sleep check can guess when you went to bed and woke up.
 * The server keeps only evening and morning moments, for 30 days.
 */
export function ActivityPing() {
  const last = useRef<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      if (!shouldPing(last.current, now, document.visibilityState === "visible")) return;
      last.current = now;
      pingActivity().catch(() => { last.current = null; }); // try again on the next tick
    };
    tick();
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return null;
}
