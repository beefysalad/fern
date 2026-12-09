import { describe, expect, it } from "vitest";
import { ASK_TABS } from "./briefing-ask";

describe("ASK_TABS", () => {
  it("offers Daily, Weekly and Schedule in that order, each with a prompt and a hint", () => {
    expect(ASK_TABS.map((t) => t.id)).toEqual(["daily", "weekly", "schedule"]);
    for (const t of ASK_TABS) {
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.text.length).toBeGreaterThan(0);
      expect(t.hint.length).toBeGreaterThan(0);
    }
  });
  it("uses the real Fern prompt commands", () => {
    expect(ASK_TABS[0].text).toBe("/mcp__fern__daily_briefing");
    expect(ASK_TABS[1].text).toBe("/mcp__fern__weekly_review");
    expect(ASK_TABS[2].text).toMatch(/\/mcp__fern__daily_briefing/);
  });
  it("warns only on the Schedule tab that a briefing that runs on its own is not read first", () => {
    const warns = ASK_TABS.filter((t) => /not read by anyone first/i.test(t.hint)).map((t) => t.id);
    expect(warns).toEqual(["schedule"]);
  });
});
