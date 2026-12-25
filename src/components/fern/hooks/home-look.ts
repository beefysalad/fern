"use client";

import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { saveHomeLookAction } from "@/app/actions/preferences";
import { qk } from "@/components/query-keys";
import { USUAL_LOOK, type HomeLook } from "@/lib/fern/home-look";
import type { Preferences } from "@/server/preferences";
import { dress } from "../app/virtual-home/look";
import { useFern } from "../store";
import { useAccountDay } from "./account";

/** The saved look (null until it has been read) and a way to save another. */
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
      client.setQueryData<Preferences>(key, (p) => p && { ...p, homeLook });
    },
    onError: () => toast("Could not save your character. Please try again."),
  });
  return { look: preferences.data?.homeLook ?? null, saving: save.isPending, save: (look: HomeLook) => save.mutateAsync(look).then(() => true, () => false) };
}

type Sheet = HTMLImageElement | HTMLCanvasElement;

/** The drawn sheet for a look, null until it is ready. If the parts can't be loaded, it is the usual one. */
export function useDressed(look: HomeLook | null): { sheet: Sheet | null; failed: boolean } {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [failed, setFailed] = useState(false);
  const wanted = look && JSON.stringify(look);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void dress(JSON.parse(wanted) as HomeLook).catch(() => dress(USUAL_LOOK)).then((s) => { if (current) setSheet(s); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [wanted]);
  return { sheet, failed: failed && !sheet };
}
