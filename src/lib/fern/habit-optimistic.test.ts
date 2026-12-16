import { describe, expect, it } from "vitest";
import type { HabitSummary } from "@/server/habits";
import { applyHabitAction, habitFields } from "./habit-optimistic";

const base = {
  id: "h", name: "Water", position: 0, schedule: "DAILY", weekdays: [], weeklyTarget: null, target: null, unit: null, step: null,
  timeMinutes: null, color: "#000000", icon: "drop", streak: 0, streakUnit: "days", best: 0, cells: [], amountToday: null,
  doneToday: false, skippedToday: false, weekDone: 0, dueToday: true,
} as unknown as HabitSummary;
const amount = (over: Partial<HabitSummary> = {}): HabitSummary => ({ ...base, target: 2000, unit: "ml", step: 250, ...over });
const T = "2026-12-16";
const run = (h: HabitSummary, action: Parameters<typeof applyHabitAction>[1]) => applyHabitAction(h, action, T, T);

describe("applyHabitAction", () => {
  it("toggles a plain habit", () => {
    expect(run(base, { type: "toggle" }).doneToday).toBe(true);
    const off = run({ ...base, doneToday: true }, { type: "toggle" });
    expect(off.doneToday).toBe(false);
    expect(off.amountToday).toBeNull();
  });
  it("toggling an undone amount habit completes it at the target", () => {
    const r = run(amount(), { type: "toggle" });
    expect(r.doneToday).toBe(true);
    expect(r.amountToday).toBe(2000);
  });
  it("adds amounts", () => {
    const r = run(amount({ amountToday: 1250 }), { type: "add", amount: 250 });
    expect(r.amountToday).toBe(1500);
    expect(r.doneToday).toBe(false);
    let h = amount();
    for (let i = 0; i < 3; i++) h = run(h, { type: "add", amount: 250 });
    expect(h.amountToday).toBe(750);
    const done = run(amount({ amountToday: 1750 }), { type: "add", amount: 250 });
    expect(done.doneToday).toBe(true);
    const down = run(amount({ amountToday: 250 }), { type: "add", amount: -250 });
    expect(down.amountToday).toBeNull();
    expect(down.doneToday).toBe(false);
  });
  it("skips and unskips", () => {
    const s = run({ ...base, doneToday: true }, { type: "skip" });
    expect(s).toMatchObject({ skippedToday: true, dueToday: false, doneToday: false, amountToday: null });
    expect(run(s, { type: "skip" })).toMatchObject({ skippedToday: false, dueToday: true });
  });
  it("leaves other days alone", () => {
    expect(applyHabitAction(base, { type: "toggle" }, "2026-12-15", T)).toBe(base);
  });
  it("habitFields picks the stored fields", () => {
    expect(Object.keys(habitFields(base)).sort()).toEqual(["amountToday", "doneToday", "dueToday", "skippedToday"]);
  });
});
