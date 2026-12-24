import { describe, expect, it } from "vitest";
import type { ProjectView } from "./tickets";
import { navProjects, problemField, shownKey } from "./project-view";

describe("shownKey", () => {
  it("suggests from the name until the code is typed by hand", () => {
    expect(shownKey("Recipe box")).toBe("RB");
    expect(shownKey("Fern")).toBe("FERN");
    expect(shownKey("")).toBe("");
  });

  it("keeps what was typed, whatever the name becomes, even when it was emptied", () => {
    expect(shownKey("Recipe box", "RCP")).toBe("RCP");
    expect(shownKey("Recipe box", "")).toBe("");
  });

  it("reduces typing to at most five capital letters", () => {
    expect(shownKey("x", "ab-1cdefg")).toBe("ABCDE");
  });
});

describe("problemField", () => {
  it.each([
    ["You already use that short code", "key"],
    ["A short code is 2 to 5 capital letters, and not NEW", "key"],
    ["A name is needed", "name"],
    ["A name is at most 40 characters", "name"],
    ["Pick one of the project colors", "color"],
    ["A description is at most 500 characters", "description"],
    ["A repository link must start with http:// or https://", "repoUrl"],
  ])("puts %j next to %s", (message, field) => {
    expect(problemField(message)).toBe(field);
  });

  it("leaves any other sentence for the whole form", () => {
    expect(problemField("Could not save the project. Please try again.")).toBeNull();
    expect(problemField("Text cannot contain the NUL character")).toBeNull();
  });
});

describe("navProjects", () => {
  const project = (key: string, patch: Partial<ProjectView> = {}): ProjectView => ({
    id: key, key, name: key + " app", color: "#7a2fc2", description: null, repoUrl: null, parked: false,
    open: 0, doing: 0, done: 0, total: 0, current: null, ...patch,
  });

  it("lists active projects and counts their tickets in Doing", () => {
    const result = navProjects([project("AB", { open: 3, doing: 2 }), project("CD", { open: 1, doing: 1 }), project("EF", { parked: true, open: 9, doing: 4 })]);
    expect(result.list).toEqual([
      { key: "AB", name: "AB app", color: "#7a2fc2", open: 3 },
      { key: "CD", name: "CD app", color: "#7a2fc2", open: 1 },
    ]);
    expect(result.count).toBe(3);
  });

  it("shows no count at zero, which is also what loading and failing look like", () => {
    expect(navProjects([]).count).toBe("");
    expect(navProjects([project("AB", { open: 2 })]).count).toBe("");
  });
});
