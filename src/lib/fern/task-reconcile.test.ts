import { describe, expect, it } from "vitest";
import type { Task } from "./types";
import { baseDayOf, eventWindowFor, reinsertAt } from "./task-reconcile";
import { zonedTimeToUtc } from "./dates";

const t = (id: string): Task => ({ id, title: id, done: false, status: "NOT_STARTED", time: null, due: null, list: "Personal" });

describe("eventWindowFor", () => {
  it("builds the window from the day the draft was opened on", () => {
    const tz = "Europe/Paris";
    const w = eventWindowFor("2026-12-16", 0, 600, 60, tz);
    expect(w.startsAt).toBe(zonedTimeToUtc("2026-12-16", 600, tz).toISOString());
    expect(w.endsAt).toBe(zonedTimeToUtc("2026-12-16", 660, tz).toISOString());
  });
  it("keeps the absolute day after the store's today has moved on", () => {
    const tz = "Europe/Paris";
    // opened on the 16th at offset 1 (the 17th); the store has since rolled to the 17th
    const w = eventWindowFor("2026-12-16", 1, 600, 30, tz);
    expect(w.startsAt).toBe(zonedTimeToUtc("2026-12-17", 600, tz).toISOString());
  });
});

describe("reinsertAt", () => {
  const list = [t("a"), t("b"), t("c"), t("d")];
  it("puts the task back at its index", () => {
    expect(reinsertAt(list.filter((x) => x.id !== "c"), t("c"), 2).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
  it("appends when the index is past the end", () => {
    expect(reinsertAt(list, t("z"), 99).map((x) => x.id)).toEqual(["a", "b", "c", "d", "z"]);
  });
  it("does not duplicate a task that is already present", () => {
    expect(reinsertAt(list, t("b"), 0)).toBe(list);
  });
});

describe("baseDayOf", () => {
  it("never lets an empty draft day through, so eventWindowFor always gets a real date", () => {
    expect(baseDayOf("", "2026-12-16")).toBe("2026-12-16");
    expect(baseDayOf(undefined, "2026-12-16")).toBe("2026-12-16");
    expect(baseDayOf("2026-12-15", "2026-12-16")).toBe("2026-12-15");
    expect(baseDayOf("", "")).toBe("");
  });
});
