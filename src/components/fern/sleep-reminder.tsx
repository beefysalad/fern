"use client";

import { useEffect } from "react";
import { fmtDuration, windDownAt } from "@/lib/fern/sleep";
import { fmt } from "@/lib/fern/utils";
import { useAccountDay } from "./hooks/account";
import { useSleep } from "./hooks/sleep";
import { showNotification } from "./reminder-bell";

const NOTIFY_KEY = "fern.reminders.notify";
const firedKey = (userId: string) => `fern.sleep.winddown.${userId}`;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };

/**
 * The wind-down nudge, 30 minutes before tonight's bedtime, at most once a day. Like every Fern reminder it fires only
 * while Fern is open, and only when browser notifications are on. Its "Going to bed" action reaches the open page as a
 * message from the service worker.
 */
export function SleepReminder() {
  const { userId, now } = useAccountDay();
  const { summary: s, bed } = useSleep();

  useEffect(() => {
    const onMessage = (e: MessageEvent) => { if (e.data?.type === "fern:bed") bed(); };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, [bed]);

  useEffect(() => {
    if (!s || !now || !userId || !s.prefs.reminder || s.bedTappedTonight) return;
    if (read(NOTIFY_KEY) !== "1" || read(firedKey(userId)) === s.today) return;
    const at = windDownAt(s.target.bedMinutes);
    // The nudge belongs to this evening: from its time until bedtime (or midnight, for a bedtime after midnight).
    const due = at <= s.target.bedMinutes ? now.minutes >= at && now.minutes < s.target.bedMinutes : now.minutes >= at;
    if (!due) return;
    try { localStorage.setItem(firedKey(userId), s.today); } catch {}
    showNotification("Time to wind down", {
      body: s.target.payback ? `Bed by ${fmt(s.target.bedMinutes)} pays back ${fmtDuration(s.target.payback)} of sleep.` : `Bed by ${fmt(s.target.bedMinutes)} to wake up rested.`,
      tag: "fern-winddown",
      data: { url: "/sleep" },
      actions: [{ action: "bed", title: "Going to bed" }],
    } as NotificationOptions);
  }, [s, now, userId]);

  return null;
}
