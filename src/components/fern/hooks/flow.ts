"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  deleteFlowAction, discardFlowAction, fetchFlow, fetchTaskFocus, finishFlowAction, logFlowAction, pauseFlowAction, resumeFlowAction,
  saveFlowPresets, saveFlowSettings, skipBreakAction, startFlowAction, type FlowLogForm,
} from "@/app/actions/flow";
import { runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { remainingMs, type FlowPreset } from "@/lib/fern/flow";
import { createFlowGate, type FlowGateKind } from "@/lib/fern/flow-gate";
import { PROVISIONAL_ID, dropProvisional, flowControlsLocked, optimisticDiscard, optimisticPresets, optimisticSettings, optimisticStart } from "@/lib/fern/flow-optimistic";
import { createLedger } from "@/lib/fern/optimistic-ledger";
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

type FlowData = { summary: FlowSummary; fetchedAt: number };

/** The one gate every start, finish and discard goes through, so two of them are never in flight (R7). */
export const flowGate = createFlowGate();
const useGateBusy = () => useSyncExternalStore(flowGate.subscribe, flowGate.busy, () => false);
const prefsLedger = createLedger<FlowSummary["prefs"]>();

/**
 * Start, finish or discard, one at a time. The gate is taken synchronously, before any await; a second call while one is
 * in flight does nothing. `shown` is the session on the person's screen: finish and discard never touch another. Start and discard show at once; finish waits for the server (spec R8). The gate is released
 * after the server answered and the Flow query was invalidated.
 */
export async function runFlowAction(o: {
  client: QueryClient; userId: string; key: readonly unknown[]; kind: FlowGateKind; input?: FlowStartInput; shown?: string; nowIso: string; toast: (m: string) => void;
}): Promise<void> {
  const { client, userId, key, kind } = o;
  const shown = o.shown ?? "";
  if (kind !== "start" && !shown) return;
  if (!flowGate.tryBegin(kind)) return;
  const patch = (fn: (s: FlowSummary) => FlowSummary) =>
    client.setQueryData<FlowData>(key, (d) => (d ? { ...d, summary: fn(d.summary) } : d));
  let failed = false;
  const before = client.getQueryData<FlowData>(key)?.summary;
  let mine: FlowData | undefined; // the cache entry this action's own optimistic patch produced
  try {
    if (kind !== "finish") {
      await client.cancelQueries({ queryKey: qk.flow(userId) });
      patch((s) => (kind === "start" ? optimisticStart(s, o.input ?? {}, o.nowIso) : s.active?.id === shown ? optimisticDiscard(s) : s));
      mine = client.getQueryData<FlowData>(key);
    }
    try {
      if (kind === "start") {
        const saved = await startFlowAction(o.input ?? {});
        // The saved session replaces this action's provisional one now, so controls unlock even if the follow-up read
        // fails. If a newer response already replaced it (even with idle), that response wins.
        if (saved?.id) patch((s) => (s.active?.id === PROVISIONAL_ID ? { ...s, active: saved } : s));
      }
      else if (kind === "finish") await finishFlowAction(shown);
      else await discardFlowAction(shown);
    } catch {
      failed = true;
      // Only undo the optimistic removal if nothing newer has replaced it since.
      const untouched = !!mine && client.getQueryData<FlowData>(key) === mine;
      patch(dropProvisional);
      // A rejected discard: the session is still live on the server, so show it again until the read says otherwise.
      if (kind === "discard" && before?.active && untouched) patch((s) => (s.active ? s : { ...s, active: before.active, breakEndsAt: before.breakEndsAt }));
    }
    await client.invalidateQueries({ queryKey: qk.flow(userId) }).catch(() => {});
    if (failed) {
      // Most often another tab already started one: show that session rather than an error.
      const hasActive = client.getQueryData<FlowData>(key)?.summary.active;
      if (kind !== "start" || !hasActive) o.toast(kind === "start" ? "Could not start Flow. Please try again." : "Could not update Flow. Please try again.");
    }
  } finally {
    flowGate.end();
  }
}

const offsetOf = (d: FlowData | undefined) => (d ? Date.parse(d.summary.now) - d.fetchedAt : 0);

/** What a task row needs to offer Focus: whether a session is already live, which task it is on, and a way to start one. */
export function useFocusStart() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const { data } = useQuery(flowQueryOptions(userId, today));
  const gateBusy = useGateBusy();
  const key = [...qk.flow(userId), today];
  const active = data?.summary.active ?? null;
  return {
    busy: !!active || gateBusy,
    activeTaskId: active?.taskId ?? null,
    start: (taskId: string) => void runFlowAction({
      client, userId, key, kind: "start", input: { taskId }, toast,
      nowIso: new Date(Date.now() + offsetOf(client.getQueryData<FlowData>(key))).toISOString(),
    }),
  };
}

export function useFlow() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = [...qk.flow(userId), today];
  const query = useQuery(flowQueryOptions(userId, today));
  const summary = query.data?.summary ?? null;
  const gateBusy = useGateBusy();
  const locked = flowControlsLocked(summary, gateBusy);
  // The server's clock minus ours, so every tab and device counts down to the same second.
  const offsetMs = query.data ? Date.parse(query.data.summary.now) - query.data.fetchedAt : 0;

  const refresh = useCallback(() => client.invalidateQueries({ queryKey: qk.flow(userId) }), [client, userId]);
  const onError = () => { void refresh(); toast("Could not update Flow. Please try again."); };
  const patch = (fn: (s: FlowSummary) => FlowSummary) => {
    const prev = client.getQueryData<FlowData>(key);
    if (prev) client.setQueryData(key, { ...prev, summary: fn(prev.summary) });
    return prev;
  };
  const serverNow = () => new Date(Date.now() + offsetMs).toISOString();
  // Read at call time, not from the render, so a double click in one frame is still caught.
  const lockedNow = () => flowControlsLocked(client.getQueryData<FlowData>(key)?.summary ?? null, flowGate.busy());
  const cancel = () => client.cancelQueries({ queryKey: qk.flow(userId) });

  const pause = useMutation({
    mutationFn: pauseFlowAction,
    onMutate: async () => { await cancel(); return patch((s) => (s.active ? { ...s, active: { ...s.active, pausedAt: serverNow() } } : s)); },
    onSettled: refresh,
    onError,
  });
  const resume = useMutation({
    mutationFn: resumeFlowAction,
    onMutate: async () => {
      await cancel();
      return patch((s) => {
        const a = s.active;
        if (!a?.pausedAt) return s;
        return { ...s, active: { ...a, pausedAt: null, pausedMs: a.pausedMs + Math.max(0, Date.parse(serverNow()) - Date.parse(a.pausedAt)) } };
      });
    },
    onSettled: refresh,
    onError,
  });
  const skip = useMutation({
    mutationFn: skipBreakAction,
    onMutate: async () => { await cancel(); return patch((s) => ({ ...s, breakEndsAt: null })); },
    onSettled: refresh,
    onError,
  });
  const log = useMutation({ mutationFn: logFlowAction, onSuccess: refresh });
  const remove = useMutation({ mutationFn: deleteFlowAction, onSuccess: refresh, onError });
  const prefsWrite = (fn: (s: FlowSummary) => FlowSummary, send: () => Promise<void>) =>
    runOptimistic<FlowData, FlowSummary["prefs"], void>({
      client, ledger: prefsLedger, queryKey: key, itemKey: `${userId}:prefs`,
      read: (d) => d.summary.prefs,
      write: (d, prefs) => ({ ...d, summary: { ...d.summary, prefs } }),
      apply: (prefs) => {
        const cur = client.getQueryData<FlowData>(key)?.summary;
        return cur ? fn({ ...cur, prefs }).prefs : prefs;
      },
      send,
    });
  const settings = useMutation({ mutationFn: (input: FlowSettingsInput) => prefsWrite((s) => optimisticSettings(s, input), () => saveFlowSettings(input)), onError });
  const presets = useMutation({ mutationFn: (list: FlowPreset[]) => prefsWrite((s) => optimisticPresets(s, list), () => saveFlowPresets(list)), onError });

  const dispatch = (kind: FlowGateKind, input?: FlowStartInput) =>
    void runFlowAction({ client, userId, key, kind, input, shown: summary?.active?.id, nowIso: serverNow(), toast });

  return {
    summary,
    offsetMs,
    refresh,
    /** True while a start, finish or discard is in flight or the session is only provisional: every session control is off. */
    locked,
    start: (input: FlowStartInput = {}) => dispatch("start", input),
    pause: () => { if (!lockedNow()) pause.mutate(); },
    resume: () => { if (!lockedNow()) resume.mutate(); },
    finish: () => dispatch("finish"),
    discard: () => dispatch("discard"),
    skip: () => { if (!lockedNow()) skip.mutate(); },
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
