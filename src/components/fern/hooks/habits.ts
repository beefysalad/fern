"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addHabit, editHabit, fetchHabits, hideHabit, logHabitDay, sortHabits } from "@/app/actions/habits";
import { runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import type { HabitAction, HabitInput } from "@/lib/fern/habit-input";
import { applyHabitAction, habitFields, type HabitFields } from "@/lib/fern/habit-optimistic";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import type { HabitSummary } from "@/server/habits";
import { useFern } from "../store";
import { useAccountDay } from "./account";

const ledger = createLedger<HabitFields>();

/** `on` is false while the page is switched off: then nothing is read. */
export function useHabits(on = true) {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = [...qk.habits(userId), today];
  const query = useQuery({ queryKey: key, queryFn: () => fetchHabits(today!), enabled: on && !!userId && !!today });
  const refresh = () => client.invalidateQueries({ queryKey: qk.habits(userId) });
  const onError = () => toast("Could not save the habit. Please try again.");
  const log = useMutation({
    mutationFn: ({ id, day, action }: { id: string; day: string; action: HabitAction }) => {
      if (!today || day !== today) return logHabitDay(id, day, action).finally(() => client.invalidateQueries({ queryKey: qk.habits(userId) }));
      return runOptimistic<HabitSummary[], HabitFields, void>({
        client, ledger, queryKey: key, itemKey: `${userId}:${id}`,
        read: (list) => { const h = list.find((x) => x.id === id); return h && habitFields(h); },
        write: (list, v) => list.map((h) => (h.id === id ? { ...h, ...v } : h)),
        apply: (v) => {
          const h = client.getQueryData<HabitSummary[]>(key)?.find((x) => x.id === id);
          return h ? habitFields(applyHabitAction({ ...h, ...v }, action, day, today)) : v;
        },
        send: () => logHabitDay(id, day, action),
      });
    },
    onError,
  });
  const create = useMutation({ mutationFn: addHabit, onSuccess: async () => { await refresh(); toast("Habit added"); }, onError });
  const update = useMutation({ mutationFn: ({ id, input }: { id: string; input: HabitInput }) => editHabit(id, input), onSuccess: async () => { await refresh(); toast("Habit saved"); }, onError });
  const archive = useMutation({ mutationFn: hideHabit, onSuccess: async () => { await refresh(); toast("Habit archived"); }, onError });
  const reorder = useMutation({ mutationFn: sortHabits, onSuccess: refresh, onError });
  const habits = query.data ?? [];
  const due = habits.filter((h) => h.dueToday);
  return {
    ...query, today, habits, due,
    doneCount: due.filter((h) => h.doneToday).length,
    /** Tap a day: done or not done. */
    toggle: (id: string, day: string) => log.mutate({ id, day, action: { type: "toggle" } }),
    add: (id: string, day: string, amount: number) => log.mutate({ id, day, action: { type: "add", amount } }),
    skip: (id: string, day: string) => log.mutate({ id, day, action: { type: "skip" } }),
    create: async (input: HabitInput): Promise<string | null> => { try { return (await create.mutateAsync(input)).id; } catch { return null; } },
    update: async (id: string, input: HabitInput) => { try { await update.mutateAsync({ id, input }); return true; } catch { return false; } },
    archive: archive.mutate, reorder: reorder.mutate,
  };
}
