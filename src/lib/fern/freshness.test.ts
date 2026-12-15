import { describe, expect, it, vi } from "vitest";
import { focusRefreshDue, rolloverDue } from "./freshness";
import { createSnapshotGate } from "./snapshot-gate";

describe("rolloverDue", () => {
  it("is false on the same day", () => {
    expect(rolloverDue({ serverToday: "2026-12-16", liveToday: "2026-12-16", lastAt: null, now: 1_000 })).toBe(false);
  });
  it("is false while the live day is unknown", () => {
    expect(rolloverDue({ serverToday: "2026-12-16", liveToday: null, lastAt: null, now: 1_000 })).toBe(false);
  });
  it("is true on a new day at the first try", () => {
    expect(rolloverDue({ serverToday: "2026-12-16", liveToday: "2026-12-17", lastAt: null, now: 1_000 })).toBe(true);
  });
  it("retries only after 60 seconds", () => {
    const a = { serverToday: "2026-12-16", liveToday: "2026-12-17", lastAt: 10_000 };
    expect(rolloverDue({ ...a, now: 10_000 + 59_000 })).toBe(false);
    expect(rolloverDue({ ...a, now: 10_000 + 60_000 })).toBe(true);
  });
});

describe("focusRefreshDue", () => {
  it("is due on the first return", () => {
    expect(focusRefreshDue({ lastAt: null, now: 5 })).toBe(true);
  });
  it("waits 60 seconds between refreshes", () => {
    expect(focusRefreshDue({ lastAt: 1_000, now: 31_000 })).toBe(false);
    expect(focusRefreshDue({ lastAt: 1_000, now: 61_000 })).toBe(true);
  });
  it("is queued by the gate, not dropped, while a write is pending", () => {
    const refresh = vi.fn();
    const gate = createSnapshotGate(refresh);
    gate.beginWrite();
    if (focusRefreshDue({ lastAt: null, now: 100_000 })) gate.requestRefresh();
    expect(refresh).not.toHaveBeenCalled();
    gate.endWrite(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
