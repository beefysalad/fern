"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { addPage, bringBackPage, eraseTrashedPage, fetchPage, fetchPageTree, fetchTrash, relocatePage, removePage, setPagePinned, sortPages } from "@/app/actions/pages";
import { createPendingGroup, invalidateWhenIdle, runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import type { TreeRow } from "@/lib/fern/page-tree";
import { restoreRows, setPinned, withoutSubtree } from "@/lib/fern/page-tree-optimistic";
import { useFern } from "../store";

const pinLedger = createLedger<boolean>();
const trashLedger = createLedger<TreeRow[]>();
/** Pin and trash patch the same tree, so a refetch waits for both. */
const treeGroup = createPendingGroup();

function useUserId() {
  const { data } = authClient.useSession();
  return data?.user.id ?? "";
}

export function usePageTree() {
  const userId = useUserId();
  const query = useQuery({ queryKey: qk.pageTree(userId), queryFn: fetchPageTree, enabled: !!userId });
  return { userId, rows: query.data ?? [], loaded: query.isSuccess, error: query.isError };
}

export function usePage(id: string) {
  const userId = useUserId();
  // A page is read fresh each time it opens, so a stale copy never overwrites newer text.
  return useQuery({ queryKey: qk.page(userId, id), queryFn: () => fetchPage(id), enabled: !!userId, gcTime: 0, staleTime: 0, retry: false });
}

export function useTrash() {
  const userId = useUserId();
  return useQuery({ queryKey: qk.pageTrash(userId), queryFn: fetchTrash, enabled: !!userId });
}

/** Everything that changes the tree: add, move, pin, trash, restore, erase. */
export function usePageActions() {
  const userId = useUserId();
  const client = useQueryClient();
  const router = useRouter();
  const { toast } = useFern();
  const refresh = () => Promise.all([invalidateWhenIdle(client, treeGroup, qk.pageTree(userId)), client.invalidateQueries({ queryKey: qk.pageTrash(userId) })]);
  const fail = (message: string) => (error: unknown) => toast(error instanceof Error && /level|limit|inside itself/i.test(error.message) ? error.message : message);

  const create = useMutation({
    mutationFn: addPage,
    onSuccess: async ({ id }) => { await refresh(); router.push(`/pages/${id}`); },
    onError: fail("Could not add the page. Please try again."),
  });
  const move = useMutation({ mutationFn: ({ id, parentId, position }: { id: string; parentId: string | null; position: number }) => relocatePage(id, { parentId, position }), onSuccess: refresh, onError: fail("Could not move the page.") });
  const reorder = useMutation({ mutationFn: ({ parentId, ids }: { parentId: string | null; ids: string[] }) => sortPages(parentId, ids), onSuccess: refresh, onError: fail("Could not reorder the pages.") });
  const pin = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) =>
      runOptimistic<TreeRow[], boolean, void>({
        client, ledger: pinLedger, group: treeGroup, queryKey: qk.pageTree(userId), itemKey: `${userId}:${id}`,
        read: (rows) => rows.find((r) => r.id === id)?.pinnedToday,
        write: (rows, v) => setPinned(rows, id, v),
        apply: () => pinned,
        send: () => setPagePinned(id, pinned),
      }),
    onSuccess: (_d, v) => { client.invalidateQueries({ queryKey: qk.pageTrash(userId) }); toast(v.pinned ? "Pinned to Today" : "Unpinned from Today"); },
    onError: fail("Could not change the pin."),
  });
  const trash = useMutation({
    mutationFn: (id: string) =>
      runOptimistic<TreeRow[], TreeRow[], void>({
        client, ledger: trashLedger, group: treeGroup, queryKey: qk.pageTree(userId), itemKey: `${userId}:${id}`,
        read: (rows) => { const { removed } = withoutSubtree(rows, id); return removed.length ? removed : undefined; },
        write: (rows, v) => (v.length ? restoreRows(rows, v) : withoutSubtree(rows, id).rows),
        apply: () => [],
        send: () => removePage(id),
      }),
    onSuccess: () => { client.invalidateQueries({ queryKey: qk.pageTrash(userId) }); toast("Moved to Trash"); },
    onError: fail("Could not move the page to Trash."),
  });
  const restore = useMutation({ mutationFn: bringBackPage, onSuccess: async () => { await refresh(); toast("Page restored"); }, onError: fail("Could not restore the page.") });
  const erase = useMutation({ mutationFn: eraseTrashedPage, onSuccess: async () => { await refresh(); toast("Deleted for good"); }, onError: fail("Could not delete the page.") });

  return {
    userId, refresh,
    create: (parentId: string | null = null) => create.mutate({ parentId }),
    creating: create.isPending,
    move: move.mutate, reorder: reorder.mutate,
    pin: (id: string, pinned: boolean) => pin.mutate({ id, pinned }),
    trash: trash.mutate, restore: restore.mutate, erase: erase.mutate,
  };
}
