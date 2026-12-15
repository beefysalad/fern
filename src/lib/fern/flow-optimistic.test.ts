import { describe, expect, it } from "vitest";
import type { FlowSummary } from "@/server/flow";
import { dropProvisional, flowControlsLocked, optimisticDiscard, optimisticPresets, optimisticSettings, optimisticStart, PROVISIONAL_ID } from "./flow-optimistic";

const iso = "2026-12-16T10:00:00.000Z";
const idle = {
  now: iso, today: "2026-12-16",
  prefs: { focusMinutes: 25, breakMinutes: 5, dailyGoal: 4, timeZone: "UTC", presets: [] },
  active: null, breakEndsAt: null, last: null, todaySessions: [], todayMinutes: 0, week: {}, planned: [], lists: [],
} as unknown as FlowSummary;

describe("optimisticStart", () => {
  it("adds a provisional running session from prefs and input", () => {
    const s = optimisticStart(idle, { label: "Write", taskId: "t1" }, iso);
    expect(s.active).toMatchObject({ id: PROVISIONAL_ID, label: "Write", taskId: "t1", listId: null, focusMinutes: 25, breakMinutes: 5, startedAt: iso, pausedAt: null, pausedMs: 0, endedAt: null, minutes: null });
    expect(s.breakEndsAt).toBeNull();
    expect(s.active?.pausedAt).toBeNull();
  });
  it("leaves a summary with an active session alone", () => {
    const running = optimisticStart(idle, {}, iso);
    expect(optimisticStart(running, { label: "x" }, iso)).toBe(running);
  });
});

describe("optimisticDiscard / settings / presets", () => {
  it("discard clears the session and break", () => {
    const s = optimisticDiscard({ ...optimisticStart(idle, {}, iso), breakEndsAt: iso });
    expect(s.active).toBeNull();
    expect(s.breakEndsAt).toBeNull();
  });
  it("settings and presets change prefs only", () => {
    expect(optimisticSettings(idle, { focusMinutes: 50, breakMinutes: 10, dailyGoal: 3 }).prefs).toMatchObject({ focusMinutes: 50, breakMinutes: 10, dailyGoal: 3, timeZone: "UTC" });
    expect(optimisticPresets(idle, [{ focus: 40, break: 8 }]).prefs.presets).toEqual([{ focus: 40, break: 8 }]);
  });
});

describe("flowControlsLocked", () => {
  it("locks while the gate is busy or the session is provisional", () => {
    expect(flowControlsLocked(idle, false)).toBe(false);
    expect(flowControlsLocked(null, false)).toBe(false);
    expect(flowControlsLocked(idle, true)).toBe(true);
    expect(flowControlsLocked(optimisticStart(idle, {}, iso), false)).toBe(true);
  });
});

describe("a rejected start", () => {
  it("drops the provisional session so only Start is offered", () => {
    const back = dropProvisional(optimisticStart(idle, {}, iso));
    expect(back.active).toBeNull();
    expect(back.breakEndsAt).toBeNull();
    expect(flowControlsLocked(back, false)).toBe(false);
  });
  it("keeps a real session", () => {
    const real = { ...optimisticStart(idle, {}, iso), active: { ...optimisticStart(idle, {}, iso).active!, id: "real" } };
    expect(dropProvisional(real)).toBe(real);
  });
});
