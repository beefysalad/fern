import { describe, expect, it } from "vitest";
import { NAVMETA, SIDEBAR_NAV } from "./data";
import { cleanHiddenPages, COMPUTER_ONLY, HIDEABLE_PAGES, sidebarSections } from "./sidebar";

const keys = (sections: ReturnType<typeof sidebarSections>) => sections.map((s) => [s.title, s.pages.map(([k]) => k)]);

describe("sidebar", () => {
  it("puts Today and Virtual Home on top, then Plan and Track", () => {
    expect(keys(sidebarSections([]))).toEqual([
      [null, ["today", "virtual-home"]],
      ["Plan", ["tasks", "projects", "calendar", "pages", "briefings", "vault", "passwords"]],
      ["Track", ["flow", "habits", "sleep", "money"]],
    ]);
  });

  it("keeps the flat page order the same as the groups", () => {
    expect(SIDEBAR_NAV.map(([k]) => k)).toEqual(sidebarSections([]).flatMap((s) => s.pages.map(([k]) => k)));
  });

  it("drops hidden pages, and a group with nothing left in it", () => {
    expect(keys(sidebarSections(["money", "vault"]))).toEqual([
      [null, ["today", "virtual-home"]],
      ["Plan", ["tasks", "projects", "calendar", "pages", "briefings", "passwords"]],
      ["Track", ["flow", "habits", "sleep"]],
    ]);
    expect(keys(sidebarSections(["flow", "habits", "sleep", "money"]))).toEqual([
      [null, ["today", "virtual-home"]],
      ["Plan", ["tasks", "projects", "calendar", "pages", "briefings", "vault", "passwords"]],
    ]);
  });

  it("lets Briefings be hidden like any other page", () => {
    expect(HIDEABLE_PAGES).toContain("briefings");
    expect(keys(sidebarSections(["briefings"]))[1]).toEqual(["Plan", ["tasks", "projects", "calendar", "pages", "vault", "passwords"]]);
    expect(cleanHiddenPages(["briefings", "money"])).toEqual(["briefings", "money"]);
  });

  it("never hides Today", () => {
    expect(HIDEABLE_PAGES).not.toContain("today");
    expect(HIDEABLE_PAGES).toContain("flow");
    expect(keys(sidebarSections(["today"]))[0]).toEqual([null, ["today", "virtual-home"]]);
  });

  it("places Passwords after Vault in every shared navigation and lets it be hidden", () => {
    const entries: readonly (readonly string[])[] = SIDEBAR_NAV;
    const vaultIndex = entries.findIndex(([key]) => key === "vault");
    expect(entries[vaultIndex + 1]).toEqual(["passwords", "Passwords", "lock"]);
    expect(NAVMETA).toHaveProperty("passwords", ["Passwords", "lock"]);
    expect(HIDEABLE_PAGES).toContain("passwords");
    expect(sidebarSections(["passwords"]).flatMap((s) => s.pages.map(([key]) => key))).not.toContain("passwords");
    expect(cleanHiddenPages(["passwords", "money", "passwords"])).toEqual(["passwords", "money"]);
  });

  it("puts Projects after All tasks and lets it be hidden", () => {
    expect(NAVMETA).toHaveProperty("projects", ["Projects", "ticket"]);
    expect(SIDEBAR_NAV[3]).toEqual(["projects", "Projects", "ticket"]);
    expect(HIDEABLE_PAGES).toContain("projects");
    expect(keys(sidebarSections(["projects"]))[1][1]).not.toContain("projects");
    expect(cleanHiddenPages(["money", "projects"])).toEqual(["projects", "money"]);
  });

  it("lets Virtual Home be hidden, which leaves Today on its own, and keeps it for computers", () => {
    expect(NAVMETA).toHaveProperty("virtual-home", ["Virtual Home", "home"]);
    expect(HIDEABLE_PAGES).toContain("virtual-home");
    expect(keys(sidebarSections(["virtual-home"]))[0]).toEqual([null, ["today"]]);
    expect(cleanHiddenPages(["money", "virtual-home"])).toEqual(["virtual-home", "money"]);
    expect(COMPUTER_ONLY).toEqual(["virtual-home"]);
  });

  it("cleans a stored list: known hideable pages only, once each, in sidebar order", () => {
    expect(cleanHiddenPages(["money", "nope", "today", "pages", "money"])).toEqual(["pages", "money"]);
  });
});
