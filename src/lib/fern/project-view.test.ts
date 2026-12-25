import { describe, expect, it } from "vitest";
import { projectInputSchema, type ProjectView } from "./tickets";
import { firstProblem, navProjects, openProjectKey, problemField, shownKey, dayName, dueAcross, dueTone, findProjects, sortProjects, timeAgo } from "./project-view";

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
    open: 0, doing: 0, done: 0, total: 0, current: null,
    next: 0, backlog: 0, overdue: 0, blocked: 0, nextDue: null, focus: [], due: [], today: "2026-12-25", lastActivity: "2026-12-24T00:00:00.000Z", ...patch,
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

describe("the Projects page", () => {
  const project = (key: string, patch: Partial<ProjectView> = {}): ProjectView => ({
    id: key, key, name: key, color: "#7a2fc2", description: null, repoUrl: null, parked: false, open: 0, doing: 0, done: 0, total: 0, current: null,
    next: 0, backlog: 0, overdue: 0, blocked: 0, nextDue: null, focus: [], due: [], today: "2026-12-25", lastActivity: "2026-12-24T00:00:00.000Z", ...patch,
  });
  const due = (dueDate: string) => ({ number: 1, title: "x", dueDate });
  const list = [
    project("AA", { name: "Wander", open: 1, nextDue: due("2027-01-05"), lastActivity: "2026-12-01T00:00:00.000Z" }),
    project("BB", { name: "kaze", open: 5, repoUrl: "https://github.com/me/terminal", lastActivity: "2026-12-20T00:00:00.000Z" }),
    project("CC", { name: "Fern", open: 3, nextDue: due("2026-12-30"), lastActivity: "2026-12-10T00:00:00.000Z" }),
  ];
  const keys = (projects: ProjectView[]) => projects.map((p) => p.key).join();

  it("sorts by last activity, name, next due with undated ones last, and open tickets", () => {
    expect((["recent", "name", "due", "open"] as const).map((by) => keys(sortProjects(list, by)))).toEqual(["BB,CC,AA", "CC,BB,AA", "CC,AA,BB", "BB,CC,AA"]);
    expect(keys(list)).toBe("AA,BB,CC");
  });
  it("counts a late ticket as the next one due", () => {
    const late = project("DD", { due: [{ number: 2, title: "y", type: "BUG", priority: null, dueDate: "2026-12-01", blocked: false }], nextDue: due("2027-02-01") });
    expect(keys(sortProjects([...list, late], "due"))).toBe("DD,CC,AA,BB");
  });
  it("finds by name, code and repository", () => {
    expect(["WAND", "cc", "terminal", " ", "zzz"].map((q) => keys(findProjects(list, q)))).toEqual(["AA", "CC", "BB", "AA,BB,CC", ""]);
  });
  it("lists what is due across projects that are not parked, soonest first", () => {
    const t = (number: number, dueDate: string) => ({ number, title: "x", type: "BUG" as const, priority: null, dueDate, blocked: false });
    const found = dueAcross([project("AA", { due: [t(1, "2026-12-26"), t(2, "2026-12-28")] }), project("BB", { due: [t(3, "2026-12-20")] }), project("CC", { parked: true, due: [t(4, "2026-12-01")] })]);
    expect(found.map((d) => `${d.key}-${d.number}`)).toEqual(["BB-3", "AA-1", "AA-2"]);
  });
  it("names days near today, and says how soon they are", () => {
    const days = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2027-12-01"];
    expect(days.map((d) => dayName(d, "2026-12-25"))).toEqual(["Yesterday", "Today", "Tomorrow", "Dec 27", "Dec 28", "Dec 1, 2027"]);
    expect(days.map((d) => dueTone(d, "2026-12-25"))).toEqual(["bad", "warn", "warn", "warn", "", ""]);
  });
  it("says how long ago something was", () => {
    const now = Date.parse("2026-12-25T12:00:00Z");
    const ago = ["2026-12-25T12:00:05Z", "2026-12-25T11:59:30Z", "2026-12-25T11:15:00Z", "2026-12-25T02:00:00Z", "2026-12-20T12:00:00Z", "2026-11-01T12:00:00Z"].map((at) => timeAgo(at, now));
    expect(ago).toEqual(["now", "now", "45m ago", "10h ago", "5d ago", "Nov 1"]);
  });
});
