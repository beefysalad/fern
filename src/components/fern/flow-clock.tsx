"use client";

import { useEffect, useRef } from "react";
import { shouldAnnounce, titleFor } from "@/lib/fern/flow-clock";
import { fmt } from "@/lib/fern/utils";
import { utcToZoned } from "@/lib/fern/dates";
import { useFlowTimer } from "./hooks/flow";
import { showNotification } from "./reminder-bell";

const NOTIFY_KEY = "fern.reminders.notify";
const notifyOn = () => { try { return localStorage.getItem(NOTIFY_KEY) === "1"; } catch { return false; } };

/** Two soft sine notes; silent where audio isn't allowed yet. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [[880, 0], [1318.5, 0.22]].forEach(([freq, at]) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.6);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.62);
    });
    setTimeout(() => void ctx.close(), 1500);
  } catch {}
}

/**
 * The Flow countdown's side effects, mounted once in the app layout: the chime and notification when a session's time
 * is up or its break ends (once across tabs), and the countdown in the tab title. Like every Fern reminder it can only
 * fire while Fern is open.
 */
export function FlowClock() {
  const { summary: s, phase, remaining, refresh } = useFlowTimer();
  const base = useRef<string | null>(null);

  useEffect(() => {
    if (!s) return;
    if (phase === "running" && remaining <= 0 && s.active) {
      if (shouldAnnounce("end", s.active.id, localStorage)) {
        chime();
        const breakEnd = new Date(Date.now() + s.active.breakMinutes * 60_000);
        if (notifyOn()) showNotification("Flow session done", { body: `Break until ${fmt(utcToZoned(breakEnd, s.prefs.timeZone).minutes)}.`, tag: "fern-flow", data: { url: "/flow" } });
      }
      void refresh();
    } else if (phase === "idle" && s.breakEndsAt && s.last) {
      // The break's time just ran out (the summary still holds it until the refetch).
      if (shouldAnnounce("break", s.last.id, localStorage)) {
        chime();
        if (notifyOn()) showNotification("Break's over", { body: "Start your next Flow session when you're ready.", tag: "fern-flow", data: { url: "/flow" } });
      }
      void refresh();
    }
  }, [s, phase, remaining, refresh]);

  // The page's own title is kept while the countdown borrows the tab title, and put back when it stops.
  useEffect(() => {
    const live = phase === "running" || phase === "break";
    if (live) {
      base.current ??= document.title;
      document.title = titleFor(remaining, phase === "break", base.current);
    } else if (base.current !== null) {
      document.title = base.current;
      base.current = null;
    }
  }, [phase, remaining]);
  useEffect(() => () => { if (base.current !== null) document.title = base.current; }, []);

  return null;
}
