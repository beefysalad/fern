import { describe, expect, it } from "vitest";
import { DEFAULT_ORDER, normalizeWidgetOrder } from "./data";

describe("normalizeWidgetOrder", () => {
  it("turns the old inbox widget into pages, in the same place", () => {
    expect(normalizeWidgetOrder(["money", "habits", "reminders", "inbox", "schedule", "focus"])).toEqual(["money", "habits", "reminders", "pages", "schedule", "focus"]);
  });
  it("drops unknown names and repeats, and adds anything missing at the end", () => {
    expect(normalizeWidgetOrder(["habits", "nope", "habits", "focus"])).toEqual(["habits", "focus", "schedule", "pages", "reminders", "money"]);
    expect(normalizeWidgetOrder(["inbox", "pages"])).toEqual(["pages", "focus", "schedule", "reminders", "habits", "money"]);
  });
  it("falls back to the default for empty or missing layouts, and leaves a good one alone", () => {
    expect(normalizeWidgetOrder([])).toEqual(DEFAULT_ORDER);
    expect(normalizeWidgetOrder(null)).toEqual(DEFAULT_ORDER);
    expect(normalizeWidgetOrder([...DEFAULT_ORDER].reverse())).toEqual([...DEFAULT_ORDER].reverse());
  });
});
