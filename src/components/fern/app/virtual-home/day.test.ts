import { expect, it } from "vitest";
import type { Cell } from "@/lib/fern/habit-rules";
import { dueSoon, keptThisWeek, lightAt, plantsFor, todaysTasks, whenDue } from "./day";

it("follows the clock", () => {
  const at = (h: number, m = 0) => lightAt(h * 60 + m);
  expect([at(0), at(4, 59), at(5), at(7, 59), at(8), at(16, 59), at(17), at(18, 29), at(18, 30), at(23, 59)]).toEqual(["night", "night", "morning", "morning", "day", "day", "sunset", "sunset", "night", "night"]);
});
it("counts only the last 7 days, and not rest days, skips or what is still open today", () => {
  const cells: Cell[] = ["miss", "miss", "done", "done", "part", "miss", "rest", "skip", "open"];
  expect(keptThisWeek([{ cells }])).toEqual({ kept: 2, of: 4 });
  expect(keptThisWeek([])).toEqual({ kept: 0, of: 0 });
});
it("blooms or dries by how much was kept, and gives a new habit time", () => {
  expect([[7, 10], [5, 10], [4, 10], [3, 10], [0, 3], [0, 2], [0, 0]].map(([kept, of]) => plantsFor({ kept, of }))).toEqual(["bloom", "usual", "usual", "dry", "dry", "usual", "usual"]);
});
it("puts today and what is late on the board, open ones first", () => {
  const task = (id: string, due: number | null, done = false) => ({ id, due, done });
  expect(todaysTasks([task("done", 0, true), task("today", 0), task("late", -2), task("old", -2, true), task("later", 1), task("some day", null)]).map((t) => t.id)).toEqual(["today", "late", "done"]);
});
it("brings a letter for unpaid bills within 3 days or late", () => {
  const bill = (due: number, paid = false) => ({ due, paid });
  expect(dueSoon([bill(3), bill(4), bill(-1), bill(0, true)]).map((b) => b.due)).toEqual([-1, 3]);
  expect([-2, -1, 0, 1, 3].map(whenDue)).toEqual(["2 days late", "1 day late", "Due today", "Due tomorrow", "Due in 3 days"]);
});
