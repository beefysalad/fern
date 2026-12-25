"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { keepHomeLookAction, saveHomeLookAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import type { HomeLook } from "@/lib/fern/home-look";
import type { Preferences } from "@/server/preferences";
import { useFern } from "../store";
import { useAccountDay } from "./account";

/** The saved look (null until it has been read), whether the person ever chose one, a way to save another, and one to keep the usual look. */
export function useHomeLook() {
  const { userId, preferences } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = qk.preferences(userId);
  const stored = async (homeLook: HomeLook) => {
    // A read that started before the save would bring the old look back.
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<Preferences>(key, (p) => p && { ...p, homeLook, homeLookChosen: true });
  };
  // Fails quietly: it only means the question comes back on the next visit.
  const keep = useMutation({ mutationFn: keepHomeLookAction, onSuccess: stored });
  const save = useMutation({
    mutationFn: (look: HomeLook) => saveHomeLookAction(look),
    onSuccess: (_, homeLook) => stored(homeLook),
    onError: () => toast("Could not save your character. Please try again."),
  });
  return { look: preferences.data?.homeLook ?? null, chosen: preferences.data?.homeLookChosen ?? true, saving: save.isPending, keep: () => keep.mutate(), save: (look: HomeLook) => save.mutateAsync(look).then(() => true, () => false) };
}
