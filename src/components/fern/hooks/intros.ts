"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { markIntroSeenAction, resetIntrosAction } from "@/app/actions/intros";
import { INTROS, presentStops, type IntroPage, type TourStop } from "@/lib/fern/intros";
import type { Preferences } from "@/server/preferences";
import { qk } from "@/components/query-keys";
import { useAccountDay } from "./account";

/**
 * Which page intros this person is done with, from the cached account preferences.
 * `seen` is null until the preferences load, so nobody sees an intro flash before the saved list arrives.
 */
export function useIntros() {
  const qc = useQueryClient();
  const { userId, preferences } = useAccountDay();
  const seen = preferences.data?.introsSeen ?? null;

  const patch = useCallback(
    (fn: (seen: IntroPage[]) => IntroPage[]) => {
      if (userId) qc.setQueryData(qk.preferences(userId), (old: Preferences | undefined) => (old ? { ...old, introsSeen: fn(old.introsSeen) } : old));
    },
    [qc, userId],
  );

  /** Hides the page's intro now and saves it. A failed save only means the intro shows again next time. */
  const markSeen = useCallback(
    (page: IntroPage) => {
      patch((s) => (s.includes(page) ? s : [...s, page]));
      void markIntroSeenAction(page).catch(() => {});
    },
    [patch],
  );

  const reset = useCallback(async () => {
    await resetIntrosAction();
    patch(() => []);
  }, [patch]);

  return { seen, markSeen, reset };
}

/* The running spotlight tour, shared by the intro card, the top bar's tour button and the Spotlight overlay. */
export type ActiveTour = { id: number; page: IntroPage; stops: TourStop[] };
let activeTour: ActiveTour | null = null;
let tourId = 0;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const set = (tour: ActiveTour | null) => {
  activeTour = tour;
  listeners.forEach((l) => l());
};

/** Starts a page's tour with the stops whose control is on screen now. Returns false (and starts nothing) when none are. */
export function startTour(page: IntroPage): boolean {
  const stops = presentStops(INTROS[page].stops, (t) => isOnScreen(tourTarget(t)));
  if (!stops.length) return false;
  set({ id: ++tourId, page, stops });
  return true;
}
export const endTour = () => set(null);

export function useActiveTour(): ActiveTour | null {
  return useSyncExternalStore(subscribe, () => activeTour, () => null);
}

/** Whether an element is laid out and at least partly inside the window (an off-canvas sidebar is not). */
export function isOnScreen(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  if (r.right <= 0 || r.left >= window.innerWidth) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

/** The control a tour stop points at. When two share a name (the sidebar and the phone's tab bar), the one showing wins. */
export const tourTarget = (target: string) => {
  const all = [...document.querySelectorAll(`[data-tour="${target}"]`)];
  return all.find((el) => isOnScreen(el)) ?? all[0] ?? null;
};
