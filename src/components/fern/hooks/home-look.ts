"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { saveHomeLookAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import type { HomeLook } from "@/lib/fern/home-look";
import type { Preferences } from "@/server/preferences";
import { useFern } from "../store";
import { useAccountDay } from "./account";

/** The saved look (null until it has been read), whether the person ever chose one, and a way to save another. */
export function useHomeLook() {
  const { userId, preferences } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = qk.preferences(userId);
  const save = useMutation({
    mutationFn: (look: HomeLook) => saveHomeLookAction(look),
    onSuccess: async (_, homeLook) => {
      // A read that started before the save would bring the old look back.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<Preferences>(key, (p) => p && { ...p, homeLook, homeLookChosen: true });
    },
    onError: () => toast("Could not save your character. Please try again."),
  });
  return { look: preferences.data?.homeLook ?? null, chosen: preferences.data?.homeLookChosen ?? true, saving: save.isPending, save: (look: HomeLook) => save.mutateAsync(look).then(() => true, () => false) };
}
