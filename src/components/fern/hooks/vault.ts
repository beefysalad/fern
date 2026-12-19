"use client";

import { useMemo } from "react";
import { replaceEqualDeep, useQuery, useQueryClient, type QueryClient, type QueryFunctionContext } from "@tanstack/react-query";
import { editVaultItem, fetchVault, markVaultDone, removeVaultItem, saveVaultLink, saveVaultText, saveVaultTitle, setVaultWatchLink } from "@/app/actions/vault";
import { createPendingGroup, invalidateWhenIdle } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { normalizeWatchUrl, restorePatch, undoPlan, watchLinksSchema, withDefaultLink, type VaultItemView } from "@/lib/fern/vault";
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

/** Every writer and reader of the Vault query shares this group, across hook consumers. */
const vaultGroup = createPendingGroup();
let idle = Promise.resolve();
let releaseIdle: () => void;

export function vaultQueryOptions(userId: string) {
  return {
    queryKey: qk.vault(userId),
    queryFn: async ({ signal }: QueryFunctionContext) => {
      // Also guard explicit fetches and a first mount with no cached data.
      while (vaultGroup.count > 0) await idle;
      signal.throwIfAborted();
      return fetchVault();
    },
    enabled: !!userId,
    refetchOnWindowFocus: () => vaultGroup.count === 0,
    refetchOnReconnect: () => vaultGroup.count === 0,
    refetchOnMount: () => vaultGroup.count === 0,
  };
}

type ViewPatch = Partial<VaultItemView>;
type ViewField = keyof VaultItemView;
type EditResult = Awaited<ReturnType<typeof editVaultItem>>;

/** Mirror the editable fields and the server's series-only progress rule in the optimistic view. */
function editView(before: VaultItemView, patch: VaultPatch, now: string): ViewPatch {
  const view: ViewPatch = {};
  if (patch.title !== undefined) view.title = patch.title;
  if (patch.kind !== undefined) view.kind = patch.kind;
  if (patch.lengthMins !== undefined) view.lengthMins = patch.lengthMins;
  if (patch.favorite !== undefined) view.favorite = patch.favorite;
  if (patch.note !== undefined) view.note = patch.note || null;
  if (patch.season !== undefined) view.season = patch.season;
  if (patch.episode !== undefined) view.episode = patch.episode;
  if (patch.watchLinks !== undefined) view.watchLinks = patch.watchLinks;
  if (patch.watching !== undefined) view.startedAt = patch.watching ? before.startedAt ?? now : null;
  if ((patch.kind ?? before.kind) !== "SERIES") {
    if (before.startedAt !== null || patch.watching !== undefined) view.startedAt = null;
    if (before.season !== null || patch.season !== undefined) view.season = null;
    if (before.episode !== null || patch.episode !== undefined) view.episode = null;
  }
  return view;
}

/** Only undo fields still showing this write's value and not owned by a later write. */
export function rollbackFields(before: VaultItemView, mine: ViewPatch, current: VaultItemView, newerFields: ViewField[]): ViewPatch {
  const rollback: ViewPatch = {};
  for (const field of Object.keys(mine) as ViewField[]) {
    const same = replaceEqualDeep(current[field], mine[field]) === current[field];
    if (same && !newerFields.includes(field)) Object.assign(rollback, { [field]: before[field] });
  }
  return rollback;
}

type QueuedWrite = {
  prepared: Promise<void>;
  settled: Promise<void>;
  fields: ViewField[];
};
const itemQueues = new Map<string, QueuedWrite[]>();
/** The last copy of each item with queued writes that the server has confirmed (or that was cached when its queue began). */
const confirmedItems = new Map<string, VaultItemView>();

/** The query/cache operations are independent of React; the hook supplies the account and client. */
export function createVaultActions(client: QueryClient, userId: string, toast: (message: string) => void) {
  const key = qk.vault(userId);
  const itemKey = (id: string) => JSON.stringify([...key, id]);
  const current = (id: string) => client.getQueryData<VaultItemView[]>(key)?.find((item) => item.id === id);

  const update = (fn: (items: VaultItemView[]) => VaultItemView[]) =>
    client.setQueryData<VaultItemView[]>(key, (old) => fn(old ?? []));
  // A duplicate response may have been read before a concurrent edit. Keep the edited copy until the idle refetch.
  const add = (item: VaultItemView) => update((items) =>
    itemQueues.has(itemKey(item.id)) && items.some((i) => i.id === item.id) ? items : insertItem(items, item));
  const replace = (id: string, patch: ViewPatch) => update((items) => patchItem(items, id, patch));
  const remove = (id: string) => update((items) => dropItem(items, id));

  /** Count the entire write, including its cache updates, and cancel older reads before it starts. */
  const track = async <T>(write: () => Promise<T>): Promise<T> => {
    if (vaultGroup.count++ === 0) idle = new Promise((resolve) => { releaseIdle = resolve; });
    try {
      await client.cancelQueries({ queryKey: key });
      return await write();
    } finally {
      if (--vaultGroup.count === 0) {
        itemQueues.clear();
        confirmedItems.clear();
        releaseIdle();
      }
      // The write's answer never waits on the background refresh.
      void invalidateWhenIdle(client, vaultGroup, key);
    }
  };

  /** Prepare optimistic patches in invocation order, then send and reconcile one write at a time per item. */
  const writeItem = (id: string, optimistic: (before: VaultItemView) => ViewPatch, send: () => Promise<EditResult>): Promise<EditResult> => {
    const queueKey = itemKey(id);
    const queue = itemQueues.get(queueKey) ?? [];
    const previous = queue.at(-1);
    // With no write pending for the item, the cache holds what the server confirmed.
    const start = current(id);
    if (queue.length === 0 && start) confirmedItems.set(queueKey, start);
    let ready!: () => void;
    let settled!: () => void;
    const entry: QueuedWrite = {
      prepared: new Promise((resolve) => { ready = resolve; }),
      settled: new Promise((resolve) => { settled = resolve; }),
      fields: [],
    };
    queue.push(entry);
    itemQueues.set(queueKey, queue);

    return track(async () => {
      let before: VaultItemView | undefined;
      let mine: ViewPatch = {};
      const isLast = () => queue.at(-1) === entry;
      const rollback = () => {
        const now = current(id);
        const newerFields = queue.slice(queue.indexOf(entry) + 1).flatMap((write) => write.fields);
        // Back to the last confirmed copy, never to a value an earlier write only showed optimistically.
        const confirmed = confirmedItems.get(queueKey) ?? before;
        if (!confirmed || !now) return;
        // The last write of the queue failing leaves nothing optimistic to protect: show the last confirmed copy whole.
        replace(id, isLast() ? confirmed : rollbackFields(confirmed, mine, now, newerFields));
      };
      try {
        await previous?.prepared;
        before = current(id);
        if (before) {
          mine = optimistic(before);
          entry.fields = Object.keys(mine) as ViewField[];
          replace(id, mine);
        }
        ready();
        await previous?.settled;
        const result = await send();
        if (result.ok) {
          confirmedItems.set(queueKey, result.item);
          if (isLast()) replace(id, result.item);
        } else if (result.rejected === "missing" && isLast()) {
          remove(id);
        } else {
          rollback();
        }
        return result;
      } catch (error) {
        rollback();
        throw error;
      } finally {
        ready();
        await previous?.settled;
        queue.splice(queue.indexOf(entry), 1);
        // Keep drained queues until the group is idle, to protect confirmed edits from overlapping duplicate adds.
        settled();
      }
    });
  };

  const saveItem = async (id: string, patch: VaultPatch): Promise<EditResult> => {
    if (patch.watchLinks !== undefined) {
      const links = watchLinksSchema.safeParse(patch.watchLinks);
      if (!links.success) return { ok: false, rejected: "invalid" };
      patch = { ...patch, watchLinks: links.data };
    }
    return writeItem(id, (before) => editView(before, patch, new Date().toISOString()), () => editVaultItem(id, patch));
  };

  const change = async (write: () => Promise<EditResult>, failure: string): Promise<boolean> => {
    try {
      const result = await write();
      if (result.ok) return true;
      if (result.rejected === "missing") { toast("That item is no longer in your Vault"); return false; }
    } catch { /* the cache is reconciled by writeItem */ }
    toast(failure);
    return false;
  };

  const editItem = (id: string, patch: VaultPatch): Promise<boolean> => {
    if (!current(id)) return Promise.resolve(false);
    return change(() => saveItem(id, patch), "Could not save that change. Please try again.");
  };

  const setWatchLink = (id: string, url: string | null): Promise<boolean> => {
    const normalized = url === null ? null : normalizeWatchUrl(url);
    if (url !== null && normalized === null) return Promise.resolve(false);
    return change(
      () => writeItem(id, (before) => ({ watchLinks: withDefaultLink(before.watchLinks, normalized) }), () => setVaultWatchLink(id, normalized)),
      "Could not save that change. Please try again.",
    );
  };

  const setDone = (id: string, done: boolean): Promise<boolean> => change(
    () => writeItem(id, (before) => ({ doneAt: done ? before.doneAt ?? new Date().toISOString() : null }), () => markVaultDone(id, done)),
    "Could not update the item. Please try again.",
  );

  /** Remove at once. A failure puts back the copy present when the delete began. */
  const deleteItem = (item: VaultItemView): Promise<boolean> => track(async () => {
    const before = current(item.id) ?? item;
    remove(item.id);
    try {
      const result = await removeVaultItem(item.id);
      if (result.ok) return true;
      toast("That item is no longer in your Vault");
      return false;
    } catch {
      add(before);
      toast("Could not delete the item. Please try again.");
      return false;
    }
  });

  /**
   * Undo: saves the browser-held copy again through the intake action it came from, then re-applies length and kind.
   * Resolves true once the item is back (or was already there), false when the caller should offer Undo again.
   */
  const restoreItem = (item: VaultItemView): Promise<boolean> => track(async () => {
    const plan = undoPlan(item);
    const opts = { watchLinks: plan.watchLinks };
    try {
      const saved = plan.action === "title" ? await saveVaultTitle({ kind: plan.kind, tmdbId: plan.tmdbId }, opts)
        : plan.action === "link" ? await saveVaultLink(plan.url, { ...opts, restore: true })
        : await saveVaultText(plan.title, plan.kind, opts);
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
  });
  return {
    add, replace, remove, editItem, setWatchLink, saveItem, setDone, deleteItem, restoreItem, track,
    retry: () => void invalidateWhenIdle(client, vaultGroup, key),
  };
}

/** The whole Vault, finished items included. Filtering happens on the client (500 item cap). */
export function useVault() {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  const client = useQueryClient();
  const { toast } = useFern();
  const query = useQuery(vaultQueryOptions(userId));
  const actions = useMemo(() => createVaultActions(client, userId, toast), [client, userId, toast]);
  return {
    items: query.data ?? [],
    loading: query.isPending,
    // A failed background refresh must not hide a list that is already showing.
    error: query.isError && query.data === undefined,
    ...actions,
  };
}
