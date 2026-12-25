"use client";

import { useQueryClient } from "@tanstack/react-query";
import { saveHomeOnTodayAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import type { Preferences } from "@/server/preferences";
import { useFern } from "../store";
import { useAccountDay } from "./account";

/** One save at a time, so a quick Undo always reaches the server after the Hide it takes back. `saved` is what the server last had. */
type Saves = { userId: string; waiting: number; last: Promise<unknown>; saved: boolean };
let saves: Saves | null = null;

/** Whether Today shows the window into Virtual Home. False until it is known, and while Virtual Home itself is switched off. */
export function useHomeOnToday() {
  const { userId, preferences } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = qk.preferences(userId), prefs = preferences.data;
  const put = async (homeOnToday: boolean) => {
    // A read that started earlier would bring the old choice back.
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<Preferences>(key, (p) => p && { ...p, homeOnToday });
  };
  const set = async (on: boolean): Promise<void> => {
    if (!prefs) return;
    // Read now, not from the render: Undo in a message is pressed long after it.
    if (saves?.userId !== userId || !saves.waiting) saves = { userId, waiting: 0, last: Promise.resolve(), saved: (client.getQueryData<Preferences>(key) ?? prefs).homeOnToday };
    const mine = saves;
    mine.waiting++;
    // The account is sent along: a save that waited must not land on whoever signed in since.
    const save = mine.last.then(() => saveHomeOnTodayAction(on, userId)).then(() => { mine.saved = on; });
    mine.last = save.catch(() => {});
    await put(on);
    let failed = false;
    try { await save; } catch { failed = true; }
    mine.waiting--;
    if (failed) toast("Could not save that. Please try again.");
    // A newer choice is on its way: that one decides.
    if (!mine.waiting) await put(mine.saved);
  };
  return { ready: !!prefs, on: !!prefs?.homeOnToday, off: !!prefs?.hiddenPages.includes("virtual-home"), set };
}
