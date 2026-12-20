import { describe, expect, it } from "vitest";
import type { Task } from "./types";
import { baseDayOf, eventWindowFor, reinsertAt, savedDuration } from "./task-reconcile";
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

describe("savedDuration", () => {
  it("keeps an overnight event's full length when only the title changed", () => {
    // UTC 23:30-01:00 is shown as 23:30-00:00 (30 min); its real length is 90 min.
    expect(savedDuration({ dur: 30, fullDur: 90 }, 30)).toBe(90);
    const w = eventWindowFor("2026-12-07", 0, 1410, savedDuration({ dur: 30, fullDur: 90 }, 30), "UTC");
    expect(w).toEqual({ startsAt: "2026-12-07T23:30:00.000Z", endsAt: "2026-12-08T01:00:00.000Z" });
  });
  it("uses the chosen length when the person changed it", () => {
    expect(savedDuration({ dur: 30, fullDur: 90 }, 60)).toBe(60);
  });
  it("uses the shown length for events that fit in their day", () => {
    expect(savedDuration({ dur: 45 }, 45)).toBe(45);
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

describe("eventWindowFor around a clock change", () => {
  it("never ends an event before it starts when the clocks skip its start", () => {
    // New York goes from 2:00 to 3:00 on March 14, 2027, so 2:30 becomes 3:30.
    expect(eventWindowFor("2027-03-14", 0, 150, 30, "America/New_York")).toEqual({ startsAt: "2027-03-14T07:30:00.000Z", endsAt: "2027-03-14T08:00:00.000Z" });
    expect(eventWindowFor("2027-03-14", 0, 540, 60, "America/New_York")).toEqual({ startsAt: "2027-03-14T13:00:00.000Z", endsAt: "2027-03-14T14:00:00.000Z" });
  });
});
