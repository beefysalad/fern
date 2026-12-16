import type { FlowSessionView } from "@/server/flow";
import { describe, expect, it } from "vitest";
import { addAnswered, askDoneAbout, mergeAnswered, ASK_DONE_WINDOW_MS, clockLabel, focusTally, wasAnswered, completeIfDue, elapsedMs, finishEarly, remainingMs, weekStats, type FlowTimes, allPresets, cleanPresets, FLOW_PRESET_LIMITS, FLOW_PRESETS, isFlowPreset, startNextFor } from "./flow";

const MIN = 60_000;
const at = (hhmm: string) => new Date(`2026-12-08T${hhmm}:00.000Z`);
const s = (over: Partial<FlowTimes> = {}): FlowTimes => ({ startedAt: at("10:00"), pausedAt: null, pausedMs: 0, focusMinutes: 25, breakMinutes: 5, ...over });

describe("flow rules", () => {
  it("elapsedMs subtracts paused time and freezes while paused", () => {
    expect(elapsedMs(s({ pausedMs: 2 * MIN }), at("10:10"))).toBe(8 * MIN);
    expect(elapsedMs(s({ pausedAt: at("10:05") }), at("13:00"))).toBe(5 * MIN);
  });

  it("remainingMs never goes negative", () => {
    expect(remainingMs(s(), at("10:05"))).toBe(20 * MIN);
    expect(remainingMs(s(), at("11:00"))).toBe(0);
  });

  it("completeIfDue ends a session at its real end, not at the time it is read", () => {
    expect(completeIfDue(s({ pausedMs: 2 * MIN }), at("10:40"))).toEqual({ endedAt: at("10:27"), minutes: 25, breakEndsAt: at("10:32") });
  });

  it("completeIfDue leaves a paused or unfinished session alone", () => {
    expect(completeIfDue(s({ pausedAt: at("10:05") }), at("15:00"))).toBeNull();
    expect(completeIfDue(s(), at("10:24"))).toBeNull();
  });

  it("finishEarly keeps whole minutes, and drops a session under a minute", () => {
    const now = new Date(at("10:00").getTime() + 9 * MIN + 59_000);
    expect(finishEarly(s(), now)).toEqual({ endedAt: now, minutes: 9, breakEndsAt: new Date(now.getTime() + 5 * MIN) });
    expect(finishEarly(s(), new Date(at("10:00").getTime() + 59_000))).toBeNull();
  });

  it("clockLabel rounds up to the second", () => {
    expect(clockLabel(1_499_001)).toBe("25:00");
    expect(clockLabel(245_000)).toBe("4:05");
    expect(clockLabel(0)).toBe("0:00");
  });

  it("weekStats files a session under the local day it started", () => {
    const w = weekStats([{ startedAt: new Date("2026-12-08T07:30:00Z"), minutes: 25, listId: null }], "2026-12-08", "America/Los_Angeles");
    expect(w.days.map((d) => d.ymd)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(w.days[0].minutes).toBe(25);
    expect(w.days[1].minutes).toBe(0);
    expect(w).toMatchObject({ total: 25, sessions: 1 });
  });

  it("weekStats counts the streak back from today, without breaking on an empty today", () => {
    const tz = "UTC";
    const on = (ymd: string, minutes = 25, listId: string | null = null) => ({ startedAt: new Date(`${ymd}T12:00:00Z`), minutes, listId });
    expect(weekStats([on("2026-12-07"), on("2026-12-06"), on("2026-12-04")], "2026-12-08", tz).streak).toBe(2);
    expect(weekStats([on("2026-12-08"), on("2026-12-07")], "2026-12-08", tz).streak).toBe(2);
    expect(weekStats([on("2026-12-05")], "2026-12-08", tz).streak).toBe(0);
  });

  it("weekStats splits this week's minutes by list, largest first", () => {
    const on = (minutes: number, listId: string | null) => ({ startedAt: new Date("2026-12-08T12:00:00Z"), minutes, listId });
    const w = weekStats([on(25, "a"), on(50, "b"), on(15, "a"), on(10, null), { startedAt: new Date("2026-11-30T12:00:00Z"), minutes: 99, listId: "c" }], "2026-12-08", "UTC");
    expect(w.byList).toEqual([{ listId: "b", minutes: 50 }, { listId: "a", minutes: 40 }, { listId: null, minutes: 10 }]);
    expect(w.total).toBe(100);
    expect(w.sessions).toBe(4);
  });
});

describe("saved presets", () => {
  it("accepts whole minutes within the limits, a zero break included", () => {
    expect(isFlowPreset({ focus: 40, break: 8 })).toBe(true);
    expect(isFlowPreset({ focus: 1, break: 0 })).toBe(true);
    expect(isFlowPreset({ focus: 180, break: 60 })).toBe(true);
  });

  it.each([
    ["no focus", { focus: 0, break: 5 }],
    ["focus past 180", { focus: 181, break: 5 }],
    ["a negative break", { focus: 25, break: -1 }],
    ["break past 60", { focus: 25, break: 61 }],
    ["a fractional length", { focus: 25.5, break: 5 }],
    ["text lengths", { focus: "25", break: "5" }],
    ["a missing break", { focus: 25 }],
    ["null", null],
  ])("rejects %s", (_label, value) => {
    expect(isFlowPreset(value)).toBe(false);
  });

  it("cleans a stored list: invalid, built-in and repeated entries go, order stays", () => {
    const stored = [{ focus: 40, break: 8 }, { focus: 25, break: 5 }, { focus: 0, break: 1 }, { focus: 40, break: 8 }, "x", { focus: 90, break: 15, extra: true }];
    expect(cleanPresets(stored)).toEqual([{ focus: 40, break: 8 }, { focus: 90, break: 15 }]);
  });

  it("reads anything that is not a list as none, and keeps at most the limit", () => {
    expect(cleanPresets(null)).toEqual([]);
    expect(cleanPresets({ focus: 40, break: 8 })).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => ({ focus: 30 + i, break: 5 }));
    expect(cleanPresets(many)).toHaveLength(FLOW_PRESET_LIMITS.max);
    expect(cleanPresets(many)[0]).toEqual({ focus: 30, break: 5 });
  });

  it("lists the built-ins first, then the saved ones", () => {
    expect(allPresets([{ focus: 40, break: 8 }])).toEqual([...FLOW_PRESETS, { focus: 40, break: 8 }]);
  });
});

describe("askDoneAbout", () => {
  const NOW = at("12:00").getTime();
  const ended = (minutesAgo: number) => new Date(NOW - minutesAgo * MIN).toISOString();
  const last = (over: Partial<{ id: string; taskId: string | null; endedAt: string | null }> = {}) => ({ id: "s1", taskId: "t1", endedAt: ended(5), ...over });
  const open = { id: "t1", done: false };

  it("asks about an open task whose session just ended", () => {
    expect(askDoneAbout(last(), open, false, NOW)).toBe(true);
  });
  it.each([
    ["there was no session", null, open, false],
    ["the session had no task", last({ taskId: null }), open, false],
    ["the session is still open", last({ endedAt: null }), open, false],
    ["the task was deleted", last(), null, false],
    ["the task is already done", last(), { id: "t1", done: true }, false],
    ["it was already answered", last(), open, true],
    ["the session ended 31 minutes ago", last({ endedAt: ended(31) }), open, false],
  ])("does not ask when %s", (_why, l, task, answered) => {
    expect(askDoneAbout(l, task, answered, NOW)).toBe(false);
  });
  it("asks right up to the 30 minute window", () => {
    expect(ASK_DONE_WINDOW_MS).toBe(30 * MIN);
    expect(askDoneAbout(last({ endedAt: new Date(NOW - ASK_DONE_WINDOW_MS + 1000).toISOString() }), open, false, NOW)).toBe(true);
    expect(askDoneAbout(last({ endedAt: new Date(NOW - ASK_DONE_WINDOW_MS).toISOString() }), open, false, NOW)).toBe(false);
  });
});

describe("focusTally", () => {
  it("says how many sessions and how long, singular for one", () => {
    expect(focusTally(1, 25)).toBe("1 session · 25m");
    expect(focusTally(3, 75)).toBe("3 sessions · 1h 15m");
  });
  it("says nothing before the first session", () => {
    expect(focusTally(0, 0)).toBeNull();
  });
});

describe("answered prompts", () => {
  it("remembers an answer and finds it again", () => {
    const stored = addAnswered(null, "s1");
    expect(wasAnswered(stored, "s1")).toBe(true);
    expect(wasAnswered(stored, "s2")).toBe(false);
  });
  it("keeps only the last 20, newest last", () => {
    let stored: string | null = null;
    for (let i = 0; i < 25; i++) stored = addAnswered(stored, `s${i}`);
    expect(wasAnswered(stored, "s4")).toBe(false);
    expect(wasAnswered(stored, "s5")).toBe(true);
    expect(wasAnswered(stored, "s24")).toBe(true);
  });
  it("treats missing, empty or broken storage as nothing answered, and recovers", () => {
    for (const bad of [null, "", "not json", "{}", '[1,2]']) expect(wasAnswered(bad, "s1")).toBe(false);
    expect(wasAnswered(addAnswered("not json", "s1"), "s1")).toBe(true);
  });
  it("does not repeat an id", () => {
    expect(JSON.parse(addAnswered(addAnswered(null, "s1"), "s1"))).toEqual(["s1"]);
  });
});

describe("mergeAnswered", () => {
  it("keeps answers from storage and from memory, so a refused write does not undo one", () => {
    const merged = mergeAnswered(JSON.stringify(["old"]), JSON.stringify(["new"]));
    expect(wasAnswered(merged, "old")).toBe(true);
    expect(wasAnswered(merged, "new")).toBe(true);
  });
  it("returns the same text for the same answers, so subscribers see no change", () => {
    expect(mergeAnswered('["a"]', '["a"]')).toBe(mergeAnswered('["a"]', '["a"]'));
    expect(mergeAnswered(null, "")).toBe("[]");
  });
});

describe("startNextFor", () => {
  const H = 3_600_000;
  const now = Date.parse("2026-12-08T12:00:00.000Z");
  const last = (endedAt: string | null) => ({ endedAt }) as unknown as FlowSessionView;
  it("returns last when idle and under 3h", () => {
    const l = last(new Date(now - (3 * H - MIN)).toISOString());
    expect(startNextFor(l, true, now)).toBe(l);
  });
  it("is null at exactly 3h", () => expect(startNextFor(last(new Date(now - 3 * H).toISOString()), true, now)).toBeNull());
  it("is null when not idle", () => expect(startNextFor(last(new Date(now - MIN).toISOString()), false, now)).toBeNull());
  it("is null without a finished last session", () => {
    expect(startNextFor(null, true, now)).toBeNull();
    expect(startNextFor(last(null), true, now)).toBeNull();
  });
});
