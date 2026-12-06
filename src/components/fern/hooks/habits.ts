"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addHabit, fetchHabits, hideHabit, sortHabits, toggleHabit } from "@/app/actions/habits";
import { qk } from "@/components/query-keys";
import { useFern } from "../store";
import { useAccountDay } from "./account";

export function useHabits() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = [...qk.habits(userId), today];
  const query = useQuery({ queryKey: key, queryFn: () => fetchHabits(today!), enabled: !!userId && !!today });
  const refresh = () => client.invalidateQueries({ queryKey: qk.habits(userId) });
  const onError = () => toast("Could not save the habit. Please try again.");
  const toggle = useMutation({ mutationFn: ({ id, day }: { id: string; day: string }) => toggleHabit(id, day), onSuccess: refresh, onError });
  const create = useMutation({ mutationFn: addHabit, onSuccess: async () => { await refresh(); toast("Habit added"); }, onError });
  const archive = useMutation({ mutationFn: hideHabit, onSuccess: refresh, onError });
  const reorder = useMutation({ mutationFn: sortHabits, onSuccess: refresh, onError });
  return {
    ...query, today,
    habits: (query.data ?? []).map((h) => ({ id: h.id, n: h.name, d: h.days.map(Number), streak: h.streak, best: h.best })),
    habit: (id: string, day: string) => toggle.mutate({ id, day }),
    addHabit: async (name: string) => { try { await create.mutateAsync(name); return true; } catch { return false; } },
    archive: archive.mutate, reorder: reorder.mutate,
  };
}
