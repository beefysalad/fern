import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAYS, dueLabel, openTasks, streak } from "./utils";
import type { FernState } from "./types";

describe("dueLabel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0)); // Wed Dec 16 2026, local time
  });
  afterEach(() => vi.useRealTimers());

  it("labels missing, past, today and tomorrow", () => {
    expect(dueLabel(null)).toBe("No date");
    expect(dueLabel(-1)).toBe("Overdue");
    expect(dueLabel(0)).toBe("Today");
    expect(dueLabel(1)).toBe("Tomorrow");
  });
  it("uses the weekday inside a week", () => {
    expect(dueLabel(5)).toBe(DAYS[(3 + 5) % 7]);
    expect(dueLabel(5)).toBe("Mon");
  });
  it("uses a short date from a week out", () => {
    expect(dueLabel(7)).toBe("Dec 23");
  });
});

describe("streak", () => {
  it("counts the trailing run", () => {
    expect(streak([0, 1, 1, 1])).toBe(3);
    expect(streak([1, 1, 0, 1, 1])).toBe(2);
  });
  it("keeps a run alive when today is not done yet", () => {
    expect(streak([1, 1, 1, 0])).toBe(3);
  });
  it("is zero when the last two days are empty, or the list is empty", () => {
    expect(streak([1, 1, 0, 0])).toBe(0);
    expect(streak([])).toBe(0);
  });
});

describe("openTasks", () => {
  it("drops done tasks", () => {
    const s = { tasks: [{ id: 1, done: true }, { id: 2, done: false }, { id: 3, done: false }] } as unknown as FernState;
    expect(openTasks(s).map((t) => t.id)).toEqual([2, 3]);
  });
});
