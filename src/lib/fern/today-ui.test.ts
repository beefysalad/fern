import { describe, expect, it } from "vitest";
import type { CalEvent, Task } from "./types";
import { buildTimeline, countdown, dayStrip, durationLabel, flowEntries, type TimelineEntry } from "./today-ui";

const ev = (o: Partial<CalEvent>): CalEvent => ({ id: "e", title: "Event", start: 600, dur: 60, day: 0, kind: "meeting", repeat: "none", anchor: 0, ...o });
const task = (o: Partial<Task>): Task => ({ id: "t", title: "Task", due: 0, time: null, done: false, status: "NOT_STARTED", list: "Work", ...o });
const habit = (o: Record<string, unknown> = {}) => ({ id: "h", name: "Read", color: "#7a2fc2", timeMinutes: 1290, dueToday: true, doneToday: false, skippedToday: false, target: null, unit: null, step: null, amountToday: null, streak: 21, streakUnit: "days" as const, schedule: "DAILY" as const, weekdays: [], weeklyTarget: null, ...o });

describe("buildTimeline", () => {
  it("orders events, timed tasks and timed habits by time, and leaves out untimed and other-day items", () => {
    const out = buildTimeline({
      now: 14 * 60,
      events: [ev({ id: "late", title: "Review", start: 15 * 60 }), ev({ id: "early", title: "Sync", start: 10 * 60 }), ev({ id: "tomorrow", day: 1 })],
      tasks: [task({ id: "a", title: "Call mom", time: 18 * 60 }), task({ id: "b", title: "No time" }), task({ id: "c", title: "Later", due: 1, time: 600 })],
      habits: [habit(), habit({ id: "h2", name: "Water", timeMinutes: null }), habit({ id: "h3", name: "Run", dueToday: false })],
    });
    expect(out.map((e) => e.title)).toEqual(["Sync", "Review", "Call mom", "Read"]);
  });
  it("marks past events, done tasks and done habits as done", () => {
    const out = buildTimeline({ now: 12 * 60, events: [ev({ start: 10 * 60 }), ev({ id: "x", title: "Next", start: 13 * 60 })], tasks: [task({ time: 700, done: true })], habits: [habit({ doneToday: true })] });
    expect(Object.fromEntries(out.map((e) => [e.title, e.done]))).toEqual({ Event: true, Next: false, Task: true, Read: true });
  });
  it("describes events, tasks and habits, and carries the join link and the quick-add step", () => {
    const out = buildTimeline({
      now: 0, events: [ev({ url: "https://meet.example/x", dur: 45 })], tasks: [task({ time: 600, list: "Home" })],
      habits: [habit({ id: "w", name: "Water", timeMinutes: 700, target: 2000, unit: "ml", step: 250, amountToday: 1250 })],
    });
    const by = Object.fromEntries(out.map((e) => [e.title, e]));
    expect(by.Event).toMatchObject({ sub: "Meeting · 45 min · Meeting link", url: "https://meet.example/x" });
    expect(by.Task.sub).toBe("Task · Home");
    expect(by.Water).toMatchObject({ addStep: 250 });
    expect(by.Water.sub).toContain("of");
  });
  it("skips a habit skipped today", () => {
    expect(buildTimeline({ now: 0, events: [], tasks: [], habits: [habit({ skippedToday: true })] })).toEqual([]);
  });
});

describe("labels", () => {
  it("formats countdowns and durations", () => {
    expect(countdown(35)).toBe("35 MIN");
    expect(countdown(80)).toBe("1 H 20 MIN");
    expect(countdown(120)).toBe("2 H");
    expect(countdown(0)).toBe("0 MIN");
    expect(durationLabel(45)).toBe("45 min");
    expect(durationLabel(60)).toBe("1 hour");
    expect(durationLabel(90)).toBe("1.5 hours");
    expect(durationLabel(120)).toBe("2 hours");
  });
});

describe("flowEntries", () => {
  it("turns finished Flow sessions into done rows at their local start time", () => {
    const [row] = flowEntries([{ id: "f1", startedAt: "2026-12-08T22:05:00Z", minutes: 25, label: "Report" }], "America/Los_Angeles");
    expect(row).toMatchObject({ key: "flow-f1", kind: "flow", id: "f1", minutes: 845, title: "Flow session", sub: "25m · Report", done: true });
    expect(flowEntries([{ id: "f2", startedAt: "2026-12-08T22:05:00Z", minutes: 25, label: null }], "America/Los_Angeles")[0].sub).toBe("25m");
  });

  it("sorts them into the timeline with everything else", () => {
    const flows = flowEntries([{ id: "f1", startedAt: "2026-12-08T17:00:00Z", minutes: 25, label: null }], "UTC");
    const rows = buildTimeline({ events: [], tasks: [], habits: [], now: 0, flows });
    expect(rows.map((r) => r.kind)).toEqual(["flow"]);
  });
});

describe("dayStrip", () => {
  const entry = (o: Partial<TimelineEntry>): TimelineEntry => ({ key: "k", kind: "flow", id: "i", minutes: 0, title: "Flow session", sub: "", color: "#0f7b6c", done: true, ...o });

  it("places each entry by its start as a share of the day and sizes it by its length", () => {
    const { marks, nowPct } = dayStrip([entry({ key: "a", minutes: 6 * 60, dur: 60 })], 12 * 60);
    expect(marks[0].left).toBeCloseTo(25);
    expect(marks[0].width).toBeCloseTo((60 / 1440) * 100);
    expect(nowPct).toBeCloseTo(50);
  });

  it("gives an entry with no length a visible minimum width and keeps it inside the day", () => {
    const { marks } = dayStrip([entry({ key: "a", minutes: 1439, dur: 1 })], 0);
    expect(marks[0].width).toBeGreaterThanOrEqual(0.6);
    expect(marks[0].left + marks[0].width).toBeLessThanOrEqual(100);
  });

  it("labels a flow session with its length and any other entry with its title", () => {
    const { marks } = dayStrip([entry({ key: "a", minutes: 25, dur: 50 }), entry({ key: "b", kind: "event", title: "Standup", minutes: 600, dur: 30 })], 700);
    expect(marks.map((m) => m.label)).toEqual(["12:25 AM · Flow 50m", "10:00 AM · Standup"]);
  });

  it("moves a label that would run into the previous one to the second lane, and drops it when both are taken", () => {
    const close = [0, 5, 10, 15].map((m) => entry({ key: `k${m}`, minutes: 8 * 60 + m, dur: 5 }));
    const { marks } = dayStrip(close, 12 * 60);
    expect(marks.map((m) => m.lane)).toEqual([0, 1, null, null]);
  });

  it("says whether anything is still ahead of the clock", () => {
    expect(dayStrip([entry({ minutes: 60, dur: 30 })], 12 * 60).restOfDayFree).toBe(true);
    expect(dayStrip([entry({ minutes: 15 * 60, dur: 30, done: false })], 12 * 60).restOfDayFree).toBe(false);
  });
});
