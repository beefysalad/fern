import { describe, expect, it } from "vitest";
import { habitInputSchema } from "./habit-input";
import { isStarterHabit, isStarterTask, starterHabits, starterTasks } from "./starter";

describe("starterTasks", () => {
  it("gives a welcome task on the first picked list, then one per picked area", () => {
    const tasks = starterTasks(["health", "work"]);
    expect(tasks.map((t) => t.list)).toEqual(["Work", "Work", "Health"]);
    expect(tasks[0]).toMatchObject({ title: expect.stringMatching(/^Try Fern/), dueOffset: 0 });
  });
  it("covers all four areas when none were picked, Home included", () => {
    const tasks = starterTasks([]);
    expect(tasks).toHaveLength(5);
    expect(new Set(tasks.map((t) => t.list))).toEqual(new Set(["Work", "Personal", "Health", "Home"]));
  });
  it("ignores unknown areas", () => {
    expect(starterTasks(["gym"]).length).toBe(5);
  });
  it("spreads due dates over the next days, never in the past", () => {
    expect(starterTasks(["work", "home", "personal", "health"]).every((t) => t.dueOffset >= 0 && t.dueOffset <= 4)).toBe(true);
  });
});

describe("starterHabits", () => {
  it("gives water and a movement habit when health was picked, reading otherwise", () => {
    expect(starterHabits(["health"]).map((h) => h.name)).toEqual(["Water, 2 litres", "Move for 20 minutes"]);
    expect(starterHabits(["work"]).map((h) => h.name)).toEqual(["Water, 2 litres", "Read for 10 minutes"]);
  });
  it("only ever gives habits the real schema accepts", () => {
    for (const set of [[], ["health"], ["work", "home"]]) for (const h of starterHabits(set)) expect(() => habitInputSchema.parse(h)).not.toThrow();
  });
});

describe("starter markers", () => {
  it("recognise every starter task and habit by title, and nothing else", () => {
    for (const set of [[], ["work"], ["health", "home"]]) {
      for (const t of starterTasks(set)) expect(isStarterTask(t.title)).toBe(true);
      for (const h of starterHabits(set)) expect(isStarterHabit(h.name)).toBe(true);
    }
    expect(isStarterTask("Call mom")).toBe(false);
    expect(isStarterHabit("Meditate")).toBe(false);
  });
});
