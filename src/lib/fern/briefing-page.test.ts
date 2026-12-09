import { describe, expect, it } from "vitest";
import type { BriefingView } from "./briefing";
import { todayIn } from "./dates";
import { briefingDayLabel, filterBriefings, groupByRecency, needsSummary, recentCount, sinkDealtWith } from "./briefing-page";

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

describe("groupByRecency", () => {
  // 2026-12-09 is a Wednesday, so this week began on Monday 2026-12-07.
  it("puts this calendar week (from Monday) under This week and the rest under Earlier, newest first", () => {
    const week = [make("tue", "DAILY", "2026-12-08"), make("mon", "WEEKLY", "2026-12-07"), make("wed", "DAILY", "2026-12-09")];
    const earlier = [make("sun", "DAILY", "2026-12-06"), make("old", "DAILY", "2026-11-20")];
    expect(groupByRecency([week[1], earlier[1], week[2], earlier[0], week[0]], "2026-12-09")).toEqual([
      { title: "This week", items: [week[2], week[0], week[1]] },
      { title: "Earlier", items: [earlier[0], earlier[1]] },
    ]);
  });

  it("leaves out a group with nothing in it", () => {
    expect(groupByRecency([list[4]], "2026-12-09")).toEqual([{ title: "Earlier", items: [list[4]] }]);
    expect(groupByRecency([], "2026-12-09")).toEqual([]);
  });

  it("on a Monday only that Monday is this week; the Sunday before is earlier", () => {
    const groups = groupByRecency([make("mon", "DAILY", "2026-12-14"), make("sun", "DAILY", "2026-12-13")], "2026-12-14");
    expect(groups.map((g) => [g.title, g.items.map((b) => b.id)])).toEqual([["This week", ["mon"]], ["Earlier", ["sun"]]]);
  });

  it("on a Sunday the whole week back to Monday is still this week", () => {
    const groups = groupByRecency([make("mon", "DAILY", "2026-12-07"), make("sun", "DAILY", "2026-12-06")], "2026-12-13");
    expect(groups.map((g) => [g.title, g.items.map((b) => b.id)])).toEqual([["This week", ["mon"]], ["Earlier", ["sun"]]]);
  });

  it("uses the user's zone for today: just after midnight Monday in Manila is already the new week", () => {
    const now = new Date("2026-12-13T16:30:00Z"); // Sunday 16:30 UTC, Monday 00:30 in Manila
    const sun = make("sun", "DAILY", "2026-12-13");
    expect(groupByRecency([sun], todayIn("UTC", now))[0].title).toBe("This week");
    expect(groupByRecency([sun], todayIn("Asia/Manila", now))[0].title).toBe("Earlier");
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
