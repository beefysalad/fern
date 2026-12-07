import { describe, expect, it } from "vitest";
import { buildTargets } from "./reminder-targets";

describe("buildTargets", () => {
  const empty = { tasks: [], events: [], bills: [], subs: [], habits: [] };
  it("places tasks and events on their calendar day, skips undated and unsaved ones", () => {
    const out = buildTargets("2026-12-10", {
      ...empty,
      tasks: [
        { id: "t1", title: "Call mom", due: 0, time: 1080, done: false, list: "Personal" },
        { id: "t2", title: "Someday", due: null, time: null, done: false, list: "Work" },
        { id: "tmp-3", title: "Saving", due: 1, time: null, done: false, list: "Work" },
      ],
      events: [{ id: "e1", title: "Review", day: 1, start: 600, url: "https://meet.example/x" }, { id: "tmp-e2", title: "Saving", day: 0, start: 0 }],
    });
    expect(out.map((t) => [t.type, t.id, t.ymd, t.minutes])).toEqual([["TASK", "t1", "2026-12-10", 1080], ["EVENT", "e1", "2026-12-11", 600]]);
    expect(out[1].url).toBe("https://meet.example/x");
  });
  it("marks paid bills and finished tasks done", () => {
    const out = buildTargets("2026-12-10", {
      ...empty,
      tasks: [{ id: "t1", title: "x", due: 0, time: null, done: true, list: "Work" }],
      bills: [{ id: "b1", name: "Rent", cat: "Housing", amt: 9000, ymd: "2026-12-12", paid: true }],
    });
    expect(out.every((t) => t.done)).toBe(true);
    expect(out[1].detail).toBe("₱9,000.00 · Housing");
  });
  it("only reminds for habits that are due today and have a time, until done or skipped", () => {
    const habits = [
      { id: "h1", name: "Read", timeMinutes: 1290, dueToday: true, doneToday: false, skippedToday: false },
      { id: "h2", name: "Run", timeMinutes: 420, dueToday: false, doneToday: false, skippedToday: false },
      { id: "h3", name: "Water", timeMinutes: null, dueToday: true, doneToday: false, skippedToday: false },
      { id: "h4", name: "Stretch", timeMinutes: 480, dueToday: true, doneToday: false, skippedToday: true },
    ];
    const out = buildTargets("2026-12-10", { ...empty, habits });
    expect(out.map((t) => [t.id, !!t.done])).toEqual([["h1", false], ["h4", true]]);
  });
});
