"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteFlowAction, discardFlowAction, fetchFlow, fetchTaskFocus, finishFlowAction, logFlowAction, pauseFlowAction, resumeFlowAction,
  saveFlowPresets, saveFlowSettings, skipBreakAction, startFlowAction, type FlowLogForm,
} from "@/app/actions/flow";
import { qk } from "@/components/query-keys";
import { remainingMs, type FlowPreset } from "@/lib/fern/flow";
import type { FlowSettingsInput, FlowStartInput, FlowSummary } from "@/server/flow";
import { useFern } from "../store";
import { useAccountDay } from "./account";

// One shared one-second clock. The interval runs only while a session or break is live; the snapshot is stable
// between ticks (it only changes when the clock ticks or someone subscribes), so renders never see it move.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let liveCount = 0;
let lastTick = 0;
const readNow = () => Math.floor(Date.now() / 1000);
function subscribeSecond(onTick: () => void) {
  listeners.add(onTick);
  lastTick = readNow();
  return () => { listeners.delete(onTick); };
}
function holdClock() {
  liveCount++;
  lastTick = readNow();
  listeners.forEach((l) => l());
  timer ??= setInterval(() => { lastTick = readNow(); listeners.forEach((l) => l()); }, 1000);
  return () => {
    liveCount--;
    if (!liveCount && timer) { clearInterval(timer); timer = null; }
  };
}
const snapshot = () => lastTick;

export type FlowPhase = "idle" | "running" | "paused" | "break";

/** Where the timer stands at `now` (already corrected to the server's clock). */
export function flowPhase(s: FlowSummary | null, now: number): { phase: FlowPhase; remaining: number; total: number } {
  if (s?.active) {
    const a = s.active;
    const times = { startedAt: new Date(a.startedAt), pausedAt: a.pausedAt ? new Date(a.pausedAt) : null, pausedMs: a.pausedMs, focusMinutes: a.focusMinutes, breakMinutes: a.breakMinutes };
    return { phase: a.pausedAt ? "paused" : "running", remaining: remainingMs(times, new Date(now)), total: a.focusMinutes * 60_000 };
  }
  if (s?.breakEndsAt && s.last && Date.parse(s.breakEndsAt) > now) {
    return { phase: "break", remaining: Date.parse(s.breakEndsAt) - now, total: s.last.breakMinutes * 60_000 };
  }
  return { phase: "idle", remaining: (s?.prefs.focusMinutes ?? 25) * 60_000, total: (s?.prefs.focusMinutes ?? 25) * 60_000 };
}

const subscribeCoarse = (onTick: () => void) => {
  const id = setInterval(onTick, 30_000);
  return () => clearInterval(id);
};
const COARSE = 30_000;

/** The current time in milliseconds, corrected to the server's clock, to the nearest 30 seconds. 0 until the client has one (never differs from the server render). */
export function useCoarseNow(offsetMs: number): number {
  const slot = useSyncExternalStore(subscribeCoarse, () => Math.floor(Date.now() / COARSE), () => 0);
  return slot ? slot * COARSE + offsetMs : 0;
}

export type TaskFocus = { sessions: number; minutes: number };

/**
 * How much focus each of the person's tasks has had (this week, if `since` is given). It sits under the same key prefix as the
 * Flow summary, so starting, finishing, logging or deleting refreshes it. It is also keyed on the last finished session, so a
 * session that ends by itself refreshes it too. Task changes don't blank it: it asks for every task that has sessions.
 */
export function useTaskFocus(since?: string): Map<string, TaskFocus> {
  const { userId, today } = useAccountDay();
  const lastId = useQuery(flowQueryOptions(userId, today)).data?.summary.last?.id ?? "none";
  const query = useQuery({
    queryKey: [...qk.flow(userId), "tasks", since ?? "all", lastId],
    queryFn: () => fetchTaskFocus(since),
    enabled: !!userId,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  return useMemo(() => new Map((query.data ?? []).map((r) => [r.taskId, { sessions: r.sessions, minutes: r.minutes }])), [query.data]);
}

/** The one Flow summary query. Every reader (the timer, the clock, a task row) shares it, so there is a single request. */
function flowQueryOptions(userId: string, today: string | null) {
  return {
    queryKey: [...qk.flow(userId), today],
    // The clock offset uses the middle of the request, so the round trip doesn't skew it.
    queryFn: async () => { const sent = Date.now(); const summary = await fetchFlow(); return { summary, fetchedAt: (sent + Date.now()) / 2 }; },
    enabled: !!userId && !!today,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  };
}

/** What a task row needs to offer Focus: whether a session is already live, which task it is on, and a way to start one. */
export function useFocusStart() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const { data } = useQuery(flowQueryOptions(userId, today));
  const begin = useMutation({
    mutationFn: startFlowAction,
    onSettled: () => client.invalidateQueries({ queryKey: qk.flow(userId) }),
    onError: () => toast("Could not start a focus session. Please try again."),
  });
  const active = data?.summary.active ?? null;
  return { busy: !!active || begin.isPending, activeTaskId: active?.taskId ?? null, start: (taskId: string) => begin.mutate({ taskId }) };
}

export function useFlow() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = [...qk.flow(userId), today];
  const query = useQuery(flowQueryOptions(userId, today));
  const summary = query.data?.summary ?? null;
  // The server's clock minus ours, so every tab and device counts down to the same second.
  const offsetMs = query.data ? Date.parse(query.data.summary.now) - query.data.fetchedAt : 0;

  const refresh = useCallback(() => client.invalidateQueries({ queryKey: qk.flow(userId) }), [client, userId]);
  const onError = () => { void refresh(); toast("Could not update Flow. Please try again."); };
  const patch = (fn: (s: FlowSummary) => FlowSummary) => {
    const prev = client.getQueryData<{ summary: FlowSummary; fetchedAt: number }>(key);
    if (prev) client.setQueryData(key, { ...prev, summary: fn(prev.summary) });
    return prev;
  };
  const serverNow = () => new Date(Date.now() + offsetMs).toISOString();

  const start = useMutation({
    mutationFn: startFlowAction,
    onSuccess: refresh,
    // Most often another tab already started one: show that session rather than an error.
    onError: async () => {
      await refresh();
      const now = client.getQueryData<{ summary: FlowSummary }>(key);
      if (!now?.summary.active) toast("Could not start Flow. Please try again.");
    },
  });
  const pause = useMutation({
    mutationFn: pauseFlowAction,
    onMutate: () => patch((s) => (s.active ? { ...s, active: { ...s.active, pausedAt: serverNow() } } : s)),
    onSettled: refresh,
    onError,
  });
  const resume = useMutation({
    mutationFn: resumeFlowAction,
    onMutate: () => patch((s) => {
      const a = s.active;
      if (!a?.pausedAt) return s;
      return { ...s, active: { ...a, pausedAt: null, pausedMs: a.pausedMs + Math.max(0, Date.parse(serverNow()) - Date.parse(a.pausedAt)) } };
    }),
    onSettled: refresh,
    onError,
  });
  const skip = useMutation({ mutationFn: skipBreakAction, onMutate: () => patch((s) => ({ ...s, breakEndsAt: null })), onSettled: refresh, onError });
  const finish = useMutation({ mutationFn: finishFlowAction, onSuccess: refresh, onError });
  const discard = useMutation({ mutationFn: discardFlowAction, onSuccess: refresh, onError });
  const log = useMutation({ mutationFn: logFlowAction, onSuccess: refresh });
  const remove = useMutation({ mutationFn: deleteFlowAction, onSuccess: refresh, onError });
  const settings = useMutation({ mutationFn: saveFlowSettings, onSuccess: refresh, onError });
  const presets = useMutation({ mutationFn: saveFlowPresets, onSettled: refresh, onError });

  return {
    summary,
    offsetMs,
    refresh,
    start: (input: FlowStartInput = {}) => start.mutate(input),
    pause: () => pause.mutate(),
    resume: () => resume.mutate(),
    finish: () => finish.mutate(),
    discard: () => discard.mutate(),
    skip: () => skip.mutate(),
    log: (input: FlowLogForm) => log.mutateAsync(input).then(() => true, () => false),
    remove: (id: string) => remove.mutate(id),
    settings: (input: FlowSettingsInput) => settings.mutate(input),
    /** Replaces the saved presets; resolves true when saved. */
    savePresets: (list: FlowPreset[]) => presets.mutateAsync(list).then(() => true, () => false),
  };
}

/** useFlow plus a live countdown that re-renders once a second while a session or break runs. */
export function useFlowTimer() {
  const flow = useFlow();
  const s = flow.summary;
  const live = !!(s?.active && !s.active.pausedAt) || !!s?.breakEndsAt;
  // The server snapshot is 0 (no clock during prerender): until the client ticks, show the timer as idle.
  useEffect(() => (live ? holdClock() : undefined), [live]);
  const tick = useSyncExternalStore(subscribeSecond, snapshot, () => 0);
  const now = tick ? tick * 1000 + flow.offsetMs : 0;
  return { ...flow, ...flowPhase(tick ? s : null, now), now };
}
