"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { briefingAsPage, fetchBriefings, handleBriefingItem, hideBriefing, releaseBriefingItem, removeBriefing, claimBriefingItem } from "@/app/actions/briefings";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import type { BriefingView } from "@/lib/fern/briefing";

type BriefingData = Awaited<ReturnType<typeof fetchBriefings>>;

function useUserId() {
  const { data } = authClient.useSession();
  return data?.user.id ?? "";
}

/** Briefings plus whether an assistant is connected. Mutations update the cached list so the card and page stay in step. */
export function useBriefings() {
  const userId = useUserId();
  const client = useQueryClient();
  const key = qk.briefings(userId);
  const query = useQuery({ queryKey: key, queryFn: fetchBriefings, enabled: !!userId });

  const patch = (update: (list: BriefingView[]) => BriefingView[]) =>
    client.setQueryData<BriefingData>(key, (old) => (old ? { ...old, briefings: update(old.briefings) } : old));
  const replace = (next: BriefingView) => patch((list) => list.map((b) => (b.id === next.id ? next : b)));
  // A briefing that is already gone on the server is gone here too.
  const refetch = () => client.invalidateQueries({ queryKey: key });

  const hide = useMutation({
    mutationFn: hideBriefing,
    onSuccess: (r) => (r.ok ? replace(r.briefing) : refetch()),
  });
  const claim = useMutation({
    mutationFn: ({ id, itemId }: { id: string; itemId: string }) => claimBriefingItem(id, itemId),
    onSuccess: (r) => (r.ok ? replace(r.briefing) : refetch()),
  });
  const handle = useMutation({
    mutationFn: ({ id, itemId, handled }: { id: string; itemId: string; handled: boolean }) => handleBriefingItem(id, itemId, handled),
    onSuccess: (r) => (r.ok ? replace(r.briefing) : refetch()),
  });
  const release = useMutation({
    mutationFn: ({ id, itemId }: { id: string; itemId: string }) => releaseBriefingItem(id, itemId),
    onSuccess: (r) => (r.ok ? replace(r.briefing) : refetch()),
  });
  const remove = useMutation({
    mutationFn: removeBriefing,
    onSuccess: (r, id) => (r.ok ? patch((list) => list.filter((b) => b.id !== id)) : refetch()),
  });
  const saveAsPage = useMutation({
    mutationFn: briefingAsPage,
    // The new page must show up in the page tree.
    onSuccess: () => client.invalidateQueries({ queryKey: qk.pageTree(userId) }),
  });

  return {
    userId,
    briefings: query.data?.briefings ?? [],
    assistantConnected: query.data?.assistantConnected ?? false,
    loaded: query.isSuccess,
    error: query.isError,
    hide, claim, release, handle, remove, saveAsPage,
  };
}
