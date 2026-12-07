"use client";

import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchVault, markVaultDone } from "@/app/actions/vault";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import type { VaultItemView } from "@/lib/fern/vault";
import { useFern } from "../store";

/** Newest first, ties broken by id descending: the order listVault returns. */
const newerFirst = (x: VaultItemView, y: VaultItemView) =>
  x.createdAt === y.createdAt ? (x.id < y.id ? 1 : x.id > y.id ? -1 : 0) : x.createdAt < y.createdAt ? 1 : -1;

/** Adds an item in its sorted place; an item with the same id is replaced, never duplicated. */
export function insertItem(items: VaultItemView[], item: VaultItemView): VaultItemView[] {
  return [...items.filter((i) => i.id !== item.id), item].sort(newerFirst);
}

/** Changes one item; every other item keeps its identity. */
export function patchItem(items: VaultItemView[], id: string, patch: Partial<VaultItemView>): VaultItemView[] {
  return items.map((i) => (i.id === id ? { ...i, ...patch, id } : i));
}

export function dropItem(items: VaultItemView[], id: string): VaultItemView[] {
  return items.filter((i) => i.id !== id);
}

function useUserId() {
  const { data } = authClient.useSession();
  return data?.user.id ?? "";
}

/** The whole Vault, finished items included. Filtering happens on the client (500 item cap). */
export function useVault() {
  const userId = useUserId();
  const client = useQueryClient();
  const { toast } = useFern();
  const key = qk.vault(userId);
  const query = useQuery({ queryKey: key, queryFn: fetchVault, enabled: !!userId });

  const update = useCallback(
    (fn: (items: VaultItemView[]) => VaultItemView[]) => client.setQueryData<VaultItemView[]>(qk.vault(userId), (old) => fn(old ?? [])),
    [client, userId],
  );
  const add = useCallback((item: VaultItemView) => update((l) => insertItem(l, item)), [update]);
  const replace = useCallback((id: string, patch: Partial<VaultItemView>) => update((l) => patchItem(l, id, patch)), [update]);
  const remove = useCallback((id: string) => update((l) => dropItem(l, id)), [update]);

  // A later toggle of the same item may already be showing; an older answer never overwrites it.
  const stillShows = (id: string, done: boolean) => {
    const now = client.getQueryData<VaultItemView[]>(qk.vault(userId))?.find((i) => i.id === id);
    return !!now && (now.doneAt !== null) === done;
  };
  const rollback = (id: string, done: boolean, before: VaultItemView | undefined) => {
    if (before && stillShows(id, done)) replace(id, { doneAt: before.doneAt });
    toast("Could not update the item. Please try again.");
  };

  // Done toggling is optimistic. Only the one item rolls back on failure, so other toggles in flight keep their state.
  const { mutate: mutateDone } = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) => markVaultDone(id, done),
    onMutate: async ({ id, done }) => {
      await client.cancelQueries({ queryKey: qk.vault(userId) });
      const before = client.getQueryData<VaultItemView[]>(qk.vault(userId))?.find((i) => i.id === id);
      replace(id, { doneAt: done ? (before?.doneAt ?? new Date().toISOString()) : null });
      return { before };
    },
    onSuccess: (result, { id, done }, ctx) => {
      if (result.ok) {
        if (stillShows(id, done)) replace(id, result.item);
      } else if (result.rejected === "missing") {
        remove(id);
        toast("That item is no longer in your Vault");
      } else {
        rollback(id, done, ctx?.before);
      }
    },
    onError: (_error, { id, done }, ctx) => rollback(id, done, ctx?.before),
  });
  const setDone = useCallback((id: string, done: boolean) => mutateDone({ id, done }), [mutateDone]);

  return {
    items: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    retry: () => void query.refetch(),
    add, replace, remove, setDone,
  };
}
