import { describe, expect, it } from "vitest";
import { SETTINGS_TABS, settingsTab, settingsTabHref } from "./settings-tabs";

describe("settings tabs", () => {
  it("has the four tabs in order, General first", () => {
    expect(SETTINGS_TABS.map((t) => t.id)).toEqual(["general", "workspace", "connections", "feedback"]);
  });

  it("reads a known tab from the query and falls back to General", () => {
    expect(settingsTab("?tab=connections")).toBe("connections");
    expect(settingsTab("tab=workspace")).toBe("workspace");
    expect(settingsTab("?tab=nope")).toBe("general");
    expect(settingsTab("?tab=")).toBe("general");
    expect(settingsTab("")).toBe("general");
    expect(settingsTab(null)).toBe("general");
  });

  it("builds the address, leaving the bare page for General", () => {
    expect(settingsTabHref("general")).toBe("/settings");
    expect(settingsTabHref("connections")).toBe("/settings?tab=connections");
  });
});
