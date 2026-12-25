"use client";

import { useQueryClient } from "@tanstack/react-query";
import { saveHomeOnTodayAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import type { Preferences } from "@/server/preferences";
import { useFern } from "../store";
import { useAccountDay } from "./account";

/** One save at a time, so a quick Undo always reaches the server after the Hide it takes back. */
let queue: Promise<unknown> = Promise.resolve();

/** Whether Today shows the window into Virtual Home. False until it is known, and while Virtual Home itself is switched off. */
export function useHomeOnToday() {
  const { userId, preferences } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = qk.preferences(userId), prefs = preferences.data;
  const put = (homeOnToday: boolean) => client.setQueryData<Preferences>(key, (p) => p && { ...p, homeOnToday });
  const set = async (on: boolean): Promise<void> => {
    // A read that started earlier would bring the old choice back.
    await client.cancelQueries({ queryKey: key });
    put(on);
    const save = queue.then(() => saveHomeOnTodayAction(on)), settled = save.catch(() => {});
    queue = settled;
    try {
      await save;
    } catch {
      toast("Could not save that. Please try again.");
      // A newer choice is on its way: that one decides.
      if (queue !== settled) return;
      put(!on);
      // What is really saved, in case an earlier choice failed too.
      await client.invalidateQueries({ queryKey: key });
    }
  };
  return { ready: !!prefs, on: !!prefs?.homeOnToday, off: !!prefs?.hiddenPages.includes("virtual-home"), set };
}
