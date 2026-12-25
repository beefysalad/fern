import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { FlowSummary } from "@/server/flow";

const m = vi.hoisted(() => ({ start: vi.fn(), finish: vi.fn(), discard: vi.fn() }));
vi.mock("@/app/actions/flow", () => ({
  startFlowAction: m.start, finishFlowAction: m.finish, discardFlowAction: m.discard,
  fetchFlow: vi.fn(), fetchTaskFocus: vi.fn(), deleteFlowAction: vi.fn(), logFlowAction: vi.fn(), pauseFlowAction: vi.fn(),
  resumeFlowAction: vi.fn(), saveFlowPresets: vi.fn(), saveFlowSettings: vi.fn(), skipBreakAction: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));
vi.mock("./account", () => ({ useAccountDay: () => ({ userId: "u", today: "2026-12-16" }) }));

import { flowGate, flowPhase, runFlowAction } from "./flow";
import { optimisticStart } from "@/lib/fern/flow-optimistic";
import { qk } from "@/components/query-keys";

const iso = "2026-12-16T10:00:00.000Z";
const t0 = Date.parse(iso);
const idle = {
  now: iso, today: "2026-12-16", prefs: { focusMinutes: 25, breakMinutes: 5, dailyGoal: 4, timeZone: "UTC", presets: [] },
  active: null, breakEndsAt: null, last: null, todaySessions: [], todayMinutes: 0, week: {}, planned: [], lists: [],
} as unknown as FlowSummary;
const key = [...qk.flow("u"), "2026-12-16"];
const setup = () => {
  const client = new QueryClient();
  client.setQueryData(key, { summary: idle, fetchedAt: t0 });
  const toast = vi.fn();
  return { client, toast, run: (kind: "start" | "finish" | "discard", input = {}, shown = client.getQueryData<{ summary: FlowSummary }>(key)?.summary.active?.id) => runFlowAction({ client, userId: "u", key, kind, input, shown, nowIso: iso, toast }) };
};
const deferred = () => { let resolve!: (v?: unknown) => void, reject!: (e: unknown) => void; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

afterEach(() => { vi.clearAllMocks(); flowGate.end(); });

describe("flowPhase", () => {
  const active = optimisticStart(idle, {}, iso).active!;
  it("covers idle, running, paused, break and an expired break", () => {
    expect(flowPhase(idle, t0).phase).toBe("idle");
    expect(flowPhase({ ...idle, active }, t0 + 1000).phase).toBe("running");
    expect(flowPhase({ ...idle, active: { ...active, pausedAt: iso } }, t0 + 1000).phase).toBe("paused");
    const last = { ...active, id: "l" };
    expect(flowPhase({ ...idle, last, breakEndsAt: new Date(t0 + 60_000).toISOString() }, t0).phase).toBe("break");
    expect(flowPhase({ ...idle, last, breakEndsAt: new Date(t0 - 1).toISOString() }, t0).phase).toBe("idle");
  });
  it("shows a provisional start as running", () => {
    expect(flowPhase(optimisticStart(idle, {}, iso), t0).phase).toBe("running");
  });
});

describe("runFlowAction through the shared gate", () => {
  it("sends one start when two are dispatched back to back", async () => {
    const d = deferred();
    m.start.mockReturnValue(d.promise);
    const { run, client } = setup();
    const a = run("start");
    const b = run("start");
    await Promise.resolve();
    d.resolve({});
    await Promise.all([a, b]);
    expect(m.start).toHaveBeenCalledTimes(1);
    expect(flowGate.busy()).toBe(false);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
  it("refuses finish and discard while a start is pending", async () => {
    const d = deferred();
    m.start.mockReturnValue(d.promise);
    const { run } = setup();
    const a = run("start");
    await run("finish");
    await run("discard");
    expect(m.finish).not.toHaveBeenCalled();
    expect(m.discard).not.toHaveBeenCalled();
    d.resolve({});
    await a;
  });
  it("shows the session at once, then a rejected start ends idle and toasts", async () => {
    const d = deferred();
    m.start.mockReturnValue(d.promise);
    const { run, client, toast } = setup();
    const a = run("start");
    await new Promise((r) => setTimeout(r, 0));
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active?.id).toBe("pending");
    d.reject(new Error("no"));
    await a;
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(flowGate.busy()).toBe(false);
  });
  it("discard clears the session at once and finish is not patched", async () => {
    const dd = deferred();
    m.discard.mockReturnValue(dd.promise);
    const { run, client } = setup();
    client.setQueryData(key, { summary: optimisticStart(idle, {}, iso), fetchedAt: t0 });
    const a = run("discard");
    await new Promise((r) => setTimeout(r, 0));
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active).toBeNull();
    dd.resolve();
    await a;
    const df = deferred();
    m.finish.mockReturnValue(df.promise);
    client.setQueryData(key, { summary: optimisticStart(idle, {}, iso), fetchedAt: t0 });
    const f = run("finish");
    await new Promise((r) => setTimeout(r, 0));
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active).not.toBeNull();
    df.resolve();
    await f;
  });
  it("replaces the provisional session with the saved one even when no follow-up read lands", async () => {
    const saved = { ...optimisticStart(idle, {}, iso).active!, id: "real-1" };
    m.start.mockResolvedValue(saved);
    const { run, client } = setup();
    await run("start");
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active?.id).toBe("real-1");
  });
  it("finish and discard name the session on screen, even when a newer one arrived before the click", async () => {
    const { run, client } = setup();
    const live = optimisticStart(idle, {}, iso), newer = { ...live, active: { ...live.active!, id: "newer" } };
    client.setQueryData(key, { summary: newer, fetchedAt: t0 });
    await run("finish", {}, "seen");
    await run("discard", {}, "seen");
    expect([m.finish.mock.calls, m.discard.mock.calls]).toEqual([[["seen"]], [["seen"]]]);
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active?.id).toBe("newer");
    await run("finish", {}, "");
    expect(m.finish).toHaveBeenCalledTimes(1);
  });
  it("a rejected discard puts the previous session back", async () => {
    m.discard.mockRejectedValue(new Error("no"));
    const { run, client } = setup();
    const live = optimisticStart(idle, {}, iso);
    client.setQueryData(key, { summary: { ...live, active: { ...live.active!, id: "real-1" } }, fetchedAt: t0 });
    await run("discard");
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active?.id).toBe("real-1");
  });
  it("a newer idle response before the start settles installs no session", async () => {
    const d = deferred();
    m.start.mockReturnValue(d.promise);
    const { run, client } = setup();
    const saved = { ...optimisticStart(idle, {}, iso).active!, id: "real-1" };
    const p = run("start");
    await new Promise((r) => setTimeout(r, 0));
    client.setQueryData(key, { summary: idle, fetchedAt: t0 + 1 });
    d.resolve(saved);
    await p;
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active).toBeNull();
  });
  it("a newer idle response before a discard is rejected is not overwritten with the old session", async () => {
    const d = deferred();
    m.discard.mockReturnValue(d.promise);
    const { run, client } = setup();
    const live = optimisticStart(idle, {}, iso);
    client.setQueryData(key, { summary: { ...live, active: { ...live.active!, id: "real-1" } }, fetchedAt: t0 });
    const p = run("discard");
    await new Promise((r) => setTimeout(r, 0));
    client.setQueryData(key, { summary: idle, fetchedAt: t0 + 1 });
    d.reject(new Error("no"));
    await p;
    expect(client.getQueryData<{ summary: FlowSummary }>(key)!.summary.active).toBeNull();
  });
});
