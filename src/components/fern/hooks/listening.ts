"use client";

import { useQuery, useQueryClient, type Query } from "@tanstack/react-query";
import { endSpotify, startSpotify } from "@/app/actions/spotify";
import { qk } from "@/components/query-keys";
import { ASK_EVERY, type Listening } from "@/lib/fern/listening";
import { useFern } from "../store";
import { useAccountDay } from "./account";
import { useReturnFlag } from "./return-flag";

type Asked = Query<Listening, Error, Listening, readonly string[]>;
/** Not while Spotify wants to be left alone, however often the person comes back to this page. */
const mayAsk = ({ state: { data, dataUpdatedAt } }: Asked) => data?.state !== "busy" || Date.now() - dataUpdatedAt >= data.waitMs;
/** When to ask again. Never for someone who is not connected: only they can change that. */
export const askAgain = ({ state: { data, status } }: Pick<Asked, "state">): number | false =>
  data?.state === "busy" ? data.waitMs : data?.state === "on" ? ASK_EVERY : !data && status === "error" ? 60_000 : false;

const SAID = { connected: "Spotify is connected", cancelled: "Spotify was not connected", failed: "Spotify could not be connected. Please try again." };

/** What the person listens to on Spotify. It is asked only while this is on the page and the page is visible. */
export function useListening() {
  const { userId } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient(), key = qk.listening(userId);
  useReturnFlag("spotify", SAID);
  const query = useQuery({
    queryKey: key, enabled: !!userId, staleTime: 0, retry: false,
    queryFn: async ({ signal }): Promise<Listening> => {
      const res = await fetch("/api/spotify/playing", { signal });
      if (!res.ok) throw new Error("Could not ask what is playing");
      return await res.json() as Listening;
    },
    refetchInterval: askAgain, refetchOnMount: mayAsk, refetchOnWindowFocus: mayAsk, refetchOnReconnect: mayAsk,
  });
  /** Goes to Spotify. The page is only still here when that failed. */
  const connect = async () => {
    const result = await startSpotify().catch(() => null);
    if (result?.ok) window.location.assign(result.url);
    else toast(result?.message ?? "Could not start connecting. Please try again.");
  };
  const disconnect = async () => {
    const result = await endSpotify().catch(() => null);
    if (!result?.ok) return toast("Could not disconnect. Please try again.");
    // An answer that is still on its way would bring the song back.
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<Listening>(key, { state: "none" });
    toast("Spotify is disconnected");
  };
  // An old song is not shown as if it still played.
  const now: Listening | null = query.isError ? { state: "busy", waitMs: 0 } : query.data ?? null;
  return { now, song: now?.state === "on" ? now.song : null, connect, disconnect };
}
export type Music = ReturnType<typeof useListening>;
