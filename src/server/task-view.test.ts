import { describe, expect, it } from "vitest";
import { listIdsByName, toClientTasks } from "./task-view";
import type { ServerTask } from "./tasks";

const base: ServerTask = { id: "t1", description: null, title: "x", listId: null, listName: null, dueDate: null, dueTime: null, done: false, status: "NOT_STARTED" };

describe("toClientTasks", () => {
  it("groups by whole days from the user's today: overdue, today, upcoming, none", () => {
    const out = toClientTasks(
      [
        { ...base, id: "a", dueDate: "2026-12-06" },
        { ...base, id: "b", dueDate: "2026-12-07" },
        { ...base, id: "c", dueDate: "2026-12-10" },
        { ...base, id: "d" },
      ],
      "2026-12-07",
    );
    expect(out.map((t) => t.due)).toEqual([-1, 0, 3, null]);
  });

  it("keeps time and done, and maps a missing or unknown list to Personal", () => {
    const [t, u] = toClientTasks([{ ...base, dueDate: "2026-12-07", dueTime: 570, done: true, listName: "Work" }, { ...base, listName: "Custom" }], "2026-12-07");
    expect(t).toMatchObject({ time: 570, done: true, list: "Work" });
    expect(u.list).toBe("Personal");
  });
});

describe("listIdsByName", () => {
  it("maps the known list names to ids and ignores others", () => {
    expect(listIdsByName([{ id: "1", name: "Work", color: "#000" }, { id: "2", name: "Other", color: "#000" }])).toEqual({ Work: "1" });
  });
});
