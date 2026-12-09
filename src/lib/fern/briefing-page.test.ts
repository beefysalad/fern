import { describe, expect, it } from "vitest";
import type { BriefingView } from "./briefing";
import { briefingDayLabel, filterBriefings, groupByRecency, recentCount } from "./briefing-page";

const make = (id: string, kind: BriefingView["kind"], forDate: string): BriefingView => ({
  id, kind, forDate, title: id, summary: "", sections: [], sources: [], dismissed: false, taskedItems: [],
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

describe("groupByRecency", () => {
  it("puts the last 7 days under This week and the rest under Earlier, newest first", () => {
    const shuffled = [list[2], list[4], list[0], list[3], list[1]];
    expect(groupByRecency(shuffled, "2026-12-09")).toEqual([
      { title: "This week", items: [list[0], list[1], list[2]] },
      { title: "Earlier", items: [list[3], list[4]] },
    ]);
  });

  it("leaves out a group with nothing in it", () => {
    expect(groupByRecency([list[4]], "2026-12-09")).toEqual([{ title: "Earlier", items: [list[4]] }]);
    expect(groupByRecency([], "2026-12-09")).toEqual([]);
  });

  it("counts a briefing 6 days back as this week and 7 days back as earlier", () => {
    expect(groupByRecency([make("a", "DAILY", "2026-12-03")], "2026-12-09")[0].title).toBe("This week");
    expect(groupByRecency([make("a", "DAILY", "2026-12-02")], "2026-12-09")[0].title).toBe("Earlier");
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
