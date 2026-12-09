import { describe, expect, it } from "vitest";
import { SIDEBAR_NAV } from "./data";
import { cleanHiddenPages, HIDEABLE_PAGES, sidebarSections } from "./sidebar";

const keys = (sections: ReturnType<typeof sidebarSections>) => sections.map((s) => [s.title, s.pages.map(([k]) => k)]);

describe("sidebar", () => {
  it("puts Today alone on top, then Plan and Track", () => {
    expect(keys(sidebarSections([]))).toEqual([
      [null, ["today"]],
      ["Plan", ["tasks", "calendar", "pages", "briefings", "vault"]],
      ["Track", ["flow", "habits", "sleep", "money"]],
    ]);
  });

  it("keeps the flat page order the same as the groups", () => {
    expect(SIDEBAR_NAV.map(([k]) => k)).toEqual(sidebarSections([]).flatMap((s) => s.pages.map(([k]) => k)));
  });

  it("drops hidden pages, and a group with nothing left in it", () => {
    expect(keys(sidebarSections(["money", "vault"]))).toEqual([
      [null, ["today"]],
      ["Plan", ["tasks", "calendar", "pages", "briefings"]],
      ["Track", ["flow", "habits", "sleep"]],
    ]);
    expect(keys(sidebarSections(["flow", "habits", "sleep", "money"]))).toEqual([
      [null, ["today"]],
      ["Plan", ["tasks", "calendar", "pages", "briefings", "vault"]],
    ]);
  });

  it("lets Briefings be hidden like any other page", () => {
    expect(HIDEABLE_PAGES).toContain("briefings");
    expect(keys(sidebarSections(["briefings"]))[1]).toEqual(["Plan", ["tasks", "calendar", "pages", "vault"]]);
    expect(cleanHiddenPages(["briefings", "money"])).toEqual(["briefings", "money"]);
  });

  it("never hides Today", () => {
    expect(HIDEABLE_PAGES).not.toContain("today");
    expect(HIDEABLE_PAGES).toContain("flow");
    expect(keys(sidebarSections(["today"]))[0]).toEqual([null, ["today"]]);
  });

  it("cleans a stored list: known hideable pages only, once each, in sidebar order", () => {
    expect(cleanHiddenPages(["money", "nope", "today", "pages", "money"])).toEqual(["pages", "money"]);
  });
});
