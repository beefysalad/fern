"use client";

import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { editVaultItem, fetchVault, markVaultDone, removeVaultItem, saveVaultLink, saveVaultText, saveVaultTitle } from "@/app/actions/vault";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { restorePatch, undoPlan, type VaultItemView } from "@/lib/fern/vault";
import type { VaultPatch } from "@/server/vault";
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

  /**
   * Saves a change to one item (a heart, a length, progress) and shows it at once. A refusal puts the old values back.
   * Resolves true when the server accepted it.
   */
  const editItem = useCallback(async (id: string, patch: VaultPatch): Promise<boolean> => {
    const before = client.getQueryData<VaultItemView[]>(qk.vault(userId))?.find((i) => i.id === id);
    if (!before) return false;
    const view: Partial<VaultItemView> = {};
    if (patch.title !== undefined) view.title = patch.title;
    if (patch.lengthMins !== undefined) view.lengthMins = patch.lengthMins;
    if (patch.favorite !== undefined) view.favorite = patch.favorite;
    if (patch.note !== undefined) view.note = patch.note || null;
    if (patch.season !== undefined) view.season = patch.season;
    if (patch.episode !== undefined) view.episode = patch.episode;
    if (patch.watching !== undefined) view.startedAt = patch.watching ? before.startedAt ?? new Date().toISOString() : null;
    replace(id, view);
    const undoView: Partial<VaultItemView> = {};
    for (const k of Object.keys(view) as (keyof VaultItemView)[]) (undoView as Record<string, unknown>)[k] = before[k];
    try {
      const result = await editVaultItem(id, patch);
      if (result.ok) { replace(id, result.item); return true; }
      if (result.rejected === "missing") { remove(id); toast("That item is no longer in your Vault"); return false; }
    } catch { /* falls through to the rollback */ }
    replace(id, undoView);
    toast("Could not save that change. Please try again.");
    return false;
  }, [client, userId, replace, remove, toast]);

  /** Removes the item at once. Resolves true when it is gone for good; a failure puts it back and says so. */
  const deleteItem = useCallback(async (item: VaultItemView): Promise<boolean> => {
    await client.cancelQueries({ queryKey: qk.vault(userId) });
    remove(item.id);
    try {
      const result = await removeVaultItem(item.id);
      if (result.ok) return true;
      // Already gone elsewhere: nothing to restore, and nothing to undo.
      toast("That item is no longer in your Vault");
      return false;
    } catch {
      add(item);
      toast("Could not delete the item. Please try again.");
      return false;
    }
  }, [client, userId, remove, add, toast]);

  /**
   * Undo: saves the browser-held copy again through the intake action it came from, then re-applies length and kind.
   * Resolves true once the item is back (or was already there), false when the caller should offer Undo again.
   */
  const restoreItem = useCallback(async (item: VaultItemView): Promise<boolean> => {
    const plan = undoPlan(item);
    try {
      const saved = plan.action === "title" ? await saveVaultTitle({ kind: plan.kind, tmdbId: plan.tmdbId })
        : plan.action === "link" ? await saveVaultLink(plan.url)
        : await saveVaultText(plan.title, plan.kind);
      if (saved.status === "full") { toast("Your Vault is full. Delete or finish some items to add more."); return false; }
      if (saved.status !== "created" && saved.status !== "duplicate") { toast("Could not restore the item. Please try again."); return false; }
      if (saved.status === "duplicate") {
        add(saved.item);
        toast(saved.restored ? "Back in your Vault" : "Already in your Vault");
        return true;
      }
      let restored = saved.item;
      const patch: VaultPatch = restorePatch(item);
      if (plan.lengthMins !== null && restored.lengthMins !== plan.lengthMins) patch.lengthMins = plan.lengthMins;
      if (plan.action === "text" && plan.kind !== restored.kind) patch.kind = plan.kind;
      // A series that is not a series any more has no progress to bring back.
      if (restored.kind !== "SERIES") { delete patch.watching; delete patch.season; delete patch.episode; }
      if (Object.keys(patch).length) {
        const edited = await editVaultItem(restored.id, patch).catch(() => null);
        if (edited?.ok) restored = edited.item;
      }
      if (item.doneAt !== null) {
        const done = await markVaultDone(restored.id, true).catch(() => null);
        if (done?.ok) restored = done.item;
      }
      add(restored);
      toast(item.doneAt !== null ? "Restored to Finished" : "Back in your Vault");
      return true;
    } catch {
      toast("Could not restore the item. Please try again.");
      return false;
    }
  }, [add, toast]);

  return {
    items: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    retry: () => void query.refetch(),
    add, replace, remove, setDone, editItem, deleteItem, restoreItem,
  };
}
