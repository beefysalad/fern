"use client";

import { homeStore } from "@/lib/fern/virtual-home-store";
import { useEffect, useRef } from "react";
import { shouldAnnounce, titleFor } from "@/lib/fern/flow-clock";
import { fmt } from "@/lib/fern/utils";
import { utcToZoned } from "@/lib/fern/dates";
import { markAnswered } from "./hooks/answered";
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
  const { summary: s, phase, remaining, now, offsetMs, refresh } = useFlowTimer();
  const base = useRef<string | null>(null);
  const prevActive = useRef<{ id: string; breakMinutes: number } | null>(null);
  const askedFor = useRef<string | null>(null);
  const pendingBreak = useRef<{ id: string; endsAt: number } | null>(null);

  // A refetch can settle a session before the countdown is seen at zero, so end and break-over are noticed as
  // changes between summaries (the session that was open is now finished; the break that was coming has passed).
  useEffect(() => {
    if (!s) return;
    // Starting another session, from anywhere, answers "did you finish?" for the one before, so a short second session cannot bring the old question back.
    if (s.active && s.last) markAnswered(s.last.id);
    const was = prevActive.current;
    prevActive.current = s.active ? { id: s.active.id, breakMinutes: s.active.breakMinutes } : null;
    if (was && !s.active && s.last?.id === was.id && s.last.minutes === s.last.focusMinutes && shouldAnnounce("end", was.id, homeStore())) {
      chime();
      const endsAt = s.last.breakEndsAt ? Date.parse(s.last.breakEndsAt) : Date.now();
      if (notifyOn()) showNotification("Flow session done", { body: `Break until ${fmt(utcToZoned(new Date(endsAt), s.prefs.timeZone).minutes)}.`, tag: "fern-flow", data: { url: "/flow" } });
    }
    if (s.active) pendingBreak.current = null; // a new session started: the old break no longer matters
    else if (s.breakEndsAt && s.last) pendingBreak.current = { id: s.last.id, endsAt: Date.parse(s.breakEndsAt) };
    else if (pendingBreak.current && s.last?.id === pendingBreak.current.id && s.last.breakEndsAt === null) pendingBreak.current = null; // skipped
  }, [s]);

  useEffect(() => {
    if (!s) return;
    // The countdown reached zero before the server settled it: ask for the settled state.
    if (phase === "running" && remaining <= 0 && s.active && askedFor.current !== s.active.id) {
      askedFor.current = s.active.id; // once per session: a refetch already in flight must not be cancelled every second
      void refresh();
    }
    const b = pendingBreak.current;
    // The break is over by our clock or by the server's (a refetch can land before the next tick, once the clock has stopped).
    if (b && !s.active && Math.max(now, Date.now() + offsetMs, Date.parse(s.now)) >= b.endsAt) {
      pendingBreak.current = null;
      if (shouldAnnounce("break", b.id, homeStore())) {
        chime();
        if (notifyOn()) showNotification("Break's over", { body: "Start your next Flow session when you're ready.", tag: "fern-flow", data: { url: "/flow" } });
      }
      void refresh();
    }
  }, [s, phase, remaining, now, offsetMs, refresh]);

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
