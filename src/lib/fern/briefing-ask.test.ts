import { describe, expect, it } from "vitest";
import { ASK_TABS, askTabs } from "./briefing-ask";
import { codexBriefingPrompt } from "./briefing-prompts";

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

describe("askTabs", () => {
  it("gives Claude exactly ASK_TABS", () => {
    expect(askTabs("claude")).toBe(ASK_TABS);
  });
  it("gives Codex the same three tabs with plain-language prompts", () => {
    const tabs = askTabs("codex");
    expect(tabs.map((t) => [t.id, t.label])).toEqual(ASK_TABS.map((t) => [t.id, t.label]));
    expect(tabs[0].text).toBe(codexBriefingPrompt("DAILY"));
    expect(tabs[1].text).toBe(codexBriefingPrompt("WEEKLY"));
    expect(tabs[2].text).toMatch(/every weekday at 8:00/i);
    expect(tabs[2].text).toContain(codexBriefingPrompt("DAILY"));
    for (const t of tabs) {
      expect(t.text).not.toMatch(/\/mcp__fern/);
      expect(t.hint.length).toBeGreaterThan(0);
      expect(t.hint).not.toMatch(/cannot use (MCP )?prompts/i);
    }
  });
  it("tells Codex users that scheduling depends on their Codex, and warns only on the Schedule tab", () => {
    const tabs = askTabs("codex");
    expect(tabs[2].hint).toMatch(/only works if your Codex can schedule/i);
    expect(tabs[2].hint).toMatch(/paste the daily prompt each morning/i);
    expect(tabs.filter((t) => /not read by anyone first/i.test(t.hint)).map((t) => t.id)).toEqual(["schedule"]);
  });
});
