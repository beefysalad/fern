"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { bringIssues, endGithub, fetchGithubStatus, fetchIssues, fetchRepos, startGithub, takeBackIssues } from "@/app/actions/github";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import type { Rejected } from "@/server/action-reply";
import type { ReturnTo } from "@/server/github";
import type { ImportInput, ImportResult } from "@/server/github-import";
import { useFern } from "../store";
import { orMessage, writeInOrder } from "./project-writes";

const FAILED = "Could not reach GitHub. Please try again.";
const say = (failed: string) => ({ missing: "That project is no longer there", failed });

/** The connection, and what can be done with it. Read again whenever the window comes back, as it can change on GitHub or in another window. */
export function useGithub() {
  const userId = authClient.useSession().data?.user.id ?? "";
  const client = useQueryClient();
  const query = useQuery({
    queryKey: qk.github(userId), enabled: !!userId, staleTime: 0,
    queryFn: async () => {
      const result = await fetchGithubStatus();
      if (!result.ok) throw new Error("Could not read the connection");
      return result.status;
    },
  });
  /** Goes to GitHub; resolves only when that did not work. */
  const connect = async (to: ReturnTo): Promise<string> => {
    const result = await orMessage(startGithub(to), say("Could not start connecting. Please try again."));
    if (!result.ok) return result.message;
    window.location.assign(result.url);
    return "";
  };
  const disconnect = async (): Promise<boolean> => {
    const result = await orMessage(endGithub(), say(""));
    if (result.ok) {
      client.removeQueries({ queryKey: qk.githubRead(userId) });
      client.setQueryData(qk.github(userId), { state: "none" });
    }
    return result.ok;
  };
  return { status: query.data ?? null, error: query.isError && !query.data, retry: () => void query.refetch(), connect, disconnect };
}

/** Something failed, maybe because the connection ended. */
const checkConnection = (client: QueryClient, userId: string) => void client.invalidateQueries({ queryKey: qk.github(userId), exact: true });

function useReading<T extends { ok: true }>(name: readonly string[], on: boolean, read: () => Promise<T | Rejected>, staleTime: number) {
  const userId = authClient.useSession().data?.user.id ?? "";
  const client = useQueryClient();
  return useQuery({
    queryKey: [...qk.githubRead(userId), ...name], enabled: on && !!userId, staleTime, retry: false,
    queryFn: async () => {
      const result = await orMessage(read(), say(FAILED));
      if (result.ok) return result;
      checkConnection(client, userId);
      throw new Error(result.message);
    },
  });
}
export const useRepos = (on: boolean) => useReading(["repos"], on, fetchRepos, 0);
export const useIssues = (repo: string) => useReading(["issues", repo], !!repo, () => fetchIssues(repo), 5 * 60_000);

/** Both in line with every other ticket change. */
export function useImport() {
  const userId = authClient.useSession().data?.user.id ?? "";
  const client = useQueryClient();
  const views = (key: string) => ({ ref: { key, number: 0 }, card: <T,>(cards: T) => cards });
  return {
    bring: async (input: ImportInput) => {
      const result = await orMessage(
        writeInOrder(client, userId, () => bringIssues(input), views("create" in input.into ? input.into.create.key : input.into.key)),
        say("Could not tell whether the import finished. Look at the project before trying again. Issues that are already there are skipped."),
      );
      if (!result.ok) checkConnection(client, userId);
      return result;
    },
    takeBack: ({ key, tickets, at }: ImportResult) => orMessage(
      writeInOrder(client, userId, () => takeBackIssues(key, tickets.map(({ id, number }) => ({ id, number })), at), views(key)), say("Could not undo the import. Please try again."),
    ),
  };
}

const SAID: Record<string, string> = {
  connected: "GitHub is connected", cancelled: "GitHub was not connected", failed: "GitHub could not be connected. Please try again.",
};
/** Says how connecting went when GitHub sends the person back, and takes that out of the address. */
export function useGithubReturn() {
  const { toast } = useFern();
  useEffect(() => {
    const url = new URL(window.location.href);
    const flag = url.searchParams.get("github");
    if (!flag) return;
    url.searchParams.delete("github");
    window.history.replaceState(null, "", url.pathname + url.search);
    if (SAID[flag]) toast(SAID[flag]);
  }, [toast]);
}
