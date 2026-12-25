"use client";

import { useQueryClient } from "@tanstack/react-query";
import { saveHomeOnTodayAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import type { Preferences } from "@/server/preferences";
import { useFern } from "../store";
import { useAccountDay } from "./account";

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
    try {
      await saveHomeOnTodayAction(on);
    } catch {
      put(!on);
      toast("Could not save that. Please try again.");
    }
  };
  return { ready: !!prefs, on: !!prefs?.homeOnToday, off: !!prefs?.hiddenPages.includes("virtual-home"), set };
}
