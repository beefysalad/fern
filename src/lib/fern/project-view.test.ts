import { describe, expect, it } from "vitest";
import { projectInputSchema, type ProjectView } from "./tickets";
import { firstProblem, navProjects, openProjectKey, problemField, shownKey } from "./project-view";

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
  const valid = { key: "FERN", name: "Fern", color: "#7a2fc2" };
  /** What the schema really says, so a reworded message fails here. */
  const said = (patch: object): string => projectInputSchema.safeParse({ ...valid, ...patch }).error!.issues[0].message;

  it.each([
    ["key", { key: "a" }],
    ["key", { key: 1 }],
    ["name", { name: "" }],
    ["name", { name: "x".repeat(41) }],
    ["name", { name: 1 }],
    ["color", { color: "red" }],
    ["description", { description: "x".repeat(501) }],
    ["description", { description: 1 }],
    ["repoUrl", { repoUrl: "nope" }],
    ["repoUrl", { repoUrl: "https://example.com/" + "x".repeat(2000) }],
  ])("puts what is wrong with %s next to it (%#)", (field, patch) => {
    expect(problemField(said(patch))).toBe(field);
  });

  // This one comes from the server, not the schema; src/server/projects.ts words it.
  it("puts a short code that is taken next to the code", () => {
    expect(problemField("You already use that short code")).toBe("key");
  });

  it("leaves any other sentence for the whole form", () => {
    expect(problemField("Could not save the project. Please try again.")).toBeNull();
    expect(problemField(said({ name: "a\u0000b" }))).toBeNull();
  });
});

describe("firstProblem", () => {
  const empty = { key: "", name: "", color: "#7a2fc2", description: "", repoUrl: "" };

  it("asks for the name before the code, as the page reads", () => {
    const message = firstProblem(empty)!;
    expect(message).toBe("A name is needed");
    expect(problemField(message)).toBe("name");
  });

  it("goes on to the next field down once those above are right", () => {
    expect(problemField(firstProblem({ ...empty, name: "Fern", repoUrl: "nope" })!)).toBe("key");
    expect(problemField(firstProblem({ ...empty, name: "Fern", key: "FERN", repoUrl: "nope" })!)).toBe("repoUrl");
  });

  it("finds nothing wrong with a name and a code", () => {
    expect(firstProblem({ ...empty, name: "Fern", key: "FERN" })).toBeNull();
  });
});

describe("openProjectKey", () => {
  it("reads the project's code from the address, in capitals", () => {
    expect(openProjectKey("/projects/fern")).toBe("FERN");
    expect(openProjectKey("/projects/FERN/12")).toBe("FERN");
  });

  it("is nothing outside one project", () => {
    expect(openProjectKey("/projects")).toBeUndefined();
    expect(openProjectKey("/pages/abc")).toBeUndefined();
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
