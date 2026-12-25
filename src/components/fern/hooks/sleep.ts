"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchSleep, goingToBed, lieDown, logNight, removeNight, saveSleepSettings, undoGoingToBed, type NightForm } from "@/app/actions/sleep";
import { qk } from "@/components/query-keys";
import type { SleepSettingsInput } from "@/server/sleep";
import { useFern } from "../store";
import { useAccountDay } from "./account";

export function useSleep() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  // Keyed by day too, so the morning guess and tonight's target refresh when the day turns.
  const query = useQuery({ queryKey: [...qk.sleep(userId), today], queryFn: fetchSleep, enabled: !!userId && !!today, refetchInterval: 5 * 60_000 });
  const refresh = () => client.invalidateQueries({ queryKey: qk.sleep(userId) });
  const onError = () => toast("Could not save your sleep. Please try again.");
  const log = useMutation({ mutationFn: logNight, onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: removeNight, onSuccess: refresh, onError });
  const unbed = useMutation({ mutationFn: ({ id }: { id: string; then?: () => void }) => undoGoingToBed(id), onSuccess: async (_, { then }) => { then?.(); await refresh(); toast("Bedtime removed."); }, onError: () => toast("Could not undo that. Please try again.") });
  // Started with what to run once the bedtime is taken back, if anything.
  const bed = useMutation<string | null, Error, (() => void) | undefined>({
    mutationFn: (onUndo) => (onUndo ? lieDown() : goingToBed()),
    onSuccess: async (id, onUndo) => {
      await refresh();
      if (id === null) toast("Good night. Fern already had your bedtime.");
      else toast("Good night. Fern noted the time.", () => unbed.mutate({ id, then: onUndo }));
    },
    onError,
  });
  const settings = useMutation({ mutationFn: saveSleepSettings, onSuccess: refresh, onError });
  return {
    summary: query.data ?? null,
    isLoading: query.isLoading,
    log: (input: NightForm) => log.mutateAsync(input).then(() => true, () => false),
    remove: (id: string) => remove.mutate(id),
    bed: () => bed.mutate(undefined),
    /** For the bed in Virtual Home: never replaces a bedtime from earlier this night. False when it failed. `onUndo` runs once it is taken back. */
    goToBed: (onUndo: () => void) => bed.mutateAsync(onUndo).then(() => true, () => false),
    isGoingToBed: bed.isPending,
    settings: (input: SleepSettingsInput) => settings.mutate(input),
  };
}
