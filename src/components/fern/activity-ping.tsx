"use client";

import { useEffect, useRef } from "react";
import { pingActivity } from "@/app/actions/sleep";

const EVERY_MS = 10 * 60_000;
const INPUTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * Whether to tell the server Fern is in use: only from a visible tab someone touched in the last 10 minutes (a tab
 * left open all night is not use), and at most once every 10 minutes.
 */
export function shouldPing(lastPingAt: number | null, now: number, visible: boolean, lastInputAt: number | null): boolean {
  if (!visible || lastInputAt === null || now - lastInputAt > EVERY_MS) return false;
  return lastPingAt === null || now - lastPingAt >= EVERY_MS;
}

/**
 * Notes now and then that Fern is in use, so the morning sleep check can guess when you went to bed and woke up.
 * The server keeps only evening and morning moments, for 30 days.
 */
export function ActivityPing() {
  const last = useRef<number | null>(null);
  const input = useRef<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      if (!shouldPing(last.current, now, document.visibilityState === "visible", input.current)) return;
      last.current = now;
      pingActivity().catch(() => { last.current = null; }); // try again on the next tick
    };
    const touched = () => { input.current = Date.now(); tick(); };
    const timer = setInterval(tick, 60_000);
    for (const e of INPUTS) window.addEventListener(e, touched, { passive: true });
    return () => { clearInterval(timer); for (const e of INPUTS) window.removeEventListener(e, touched); };
  }, []);
  return null;
}
