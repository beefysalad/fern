import { describe, expect, it } from "vitest";
import type { BriefingView } from "./briefing";
import { briefingDayLabel, filterBriefings, needsSummary, recentCount, sinkDealtWith } from "./briefing-page";

const make = (id: string, kind: BriefingView["kind"], forDate: string): BriefingView => ({
  id, kind, forDate, title: id, summary: "", sections: [], sources: [], dismissed: false, dismissedAt: null, taskedItems: [], handledItems: [],
  createdAt: "2026-12-09T08:00:00.000Z", updatedAt: "2026-12-09T08:00:00.000Z",
});
const list = [
  make("d9", "DAILY", "2026-12-09"), make("d8", "DAILY", "2026-12-08"), make("w1", "WEEKLY", "2026-12-03"),
  make("c", "CUSTOM", "2026-12-02"), make("old", "DAILY", "2026-11-20"),
];

describe("filterBriefings", () => {
  it("keeps everything for All and one kind for Daily or Weekly", () => {
    expect(filterBriefings(list, "all")).toHaveLength(5);
    expect(filterBriefings(list, "DAILY").map((b) => b.id)).toEqual(["d9", "d8", "old"]);
    expect(filterBriefings(list, "WEEKLY").map((b) => b.id)).toEqual(["w1"]);
  });
});

describe("recentCount", () => {
  it("counts briefings from the last 7 days", () => {
    expect(recentCount(list, "2026-12-09")).toBe(3);
  });
});

describe("briefingDayLabel", () => {
  it("names the day in short form", () => {
    expect(briefingDayLabel("2026-12-09")).toBe("Wed, Dec 9");
  });
});

describe("needsSummary", () => {
  const withNeeds = (ids: string[], over: Partial<BriefingView> = {}): BriefingView => ({
    ...make("b", "DAILY", "2026-12-09"),
    sections: [
      { id: "s1", heading: "Needs you", group: "needs", items: ids.map((id) => ({ id, text: id })) },
      { id: "s2", heading: "Waiting", group: "waiting", items: [{ id: "w", text: "w" }] },
    ],
    ...over,
  });
  it("counts open needs items only, ignoring other sections", () => {
    expect(needsSummary(withNeeds(["a", "b", "c"]))).toEqual({ left: 3, total: 3, text: "3 items need you" });
    expect(needsSummary(withNeeds(["a"]))).toEqual({ left: 1, total: 1, text: "1 item needs you" });
  });
  it("does not count items that are handled or already added as tasks", () => {
    const b = withNeeds(["a", "b", "c"], { handledItems: ["a"], taskedItems: ["b"] });
    expect(needsSummary(b)).toEqual({ left: 1, total: 3, text: "1 item needs you" });
  });
  it("says All handled when every needs item is dealt with, and Nothing needs you when there are none", () => {
    expect(needsSummary(withNeeds(["a"], { handledItems: ["a"] })).text).toBe("All handled");
    expect(needsSummary(withNeeds([])).text).toBe("Nothing needs you");
    expect(needsSummary(make("x", "DAILY", "2026-12-09")).text).toBe("Nothing needs you");
  });
});

describe("sinkDealtWith", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  it("moves dealt-with items to the end, keeping the order within each part", () => {
    expect(sinkDealtWith(items, new Set(["a", "c"])).map((i) => i.id)).toEqual(["b", "d", "a", "c"]);
  });
  it("leaves the list alone when nothing is dealt with, and does not change the input", () => {
    expect(sinkDealtWith(items, new Set()).map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });
});
