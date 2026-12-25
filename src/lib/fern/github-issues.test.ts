import { describe, expect, it } from "vitest";
import { isRepoName, issueId, labelsOf, notesOf, repoOf, splitTitle, statusOf, textOf, titleOf, typeOf } from "./github-issues";

const issue = (over: Partial<Parameters<typeof typeOf>[0]> = {}) => ({ title: "Board is slow", kind: null, labels: [], ...over });

describe("repo names and links", () => {
  it("takes owner/name and nothing that could leave its place in an address", () => {
    expect(["me/fern", "a-b/c.d_e"].every(isRepoName)).toBe(true);
    expect(["fern", "me/fern/issues", "../user", "me/..", "me/fern?x", "me /fern", ""].some(isRepoName)).toBe(false);
  });
  it("reads a repository link in any case, and no other link", () => {
    expect(repoOf("https://github.com/Me/Fern.git")).toBe("me/fern");
    expect(repoOf("https://github.com/me/fern/")).toBe("me/fern");
    expect([null, "https://gitlab.com/me/fern", "https://github.com/me", "https://github.com/me/fern/pulls"].map(repoOf)).toEqual([null, null, null, null]);
  });
  it("names an issue the same whatever the case, and not a longer number", () => {
    expect(issueId("https://github.com/Me/Fern/issues/18#issuecomment-1")).toBe("me/fern#18");
    expect(issueId("https://github.com/me/fern/issues/185")).toBe("me/fern#185");
    expect(issueId("https://github.com/me/fern/pull/18")).toBeNull();
  });
});

describe("title and type", () => {
  it.each([
    ["[Bug] Board is slow", "BUG", "Board is slow"], ["feat: add lanes", "FEATURE", "add lanes"], ["fix(board)!: keep order", "BUG", "keep order"],
    ["Feature request: lanes", "FEATURE", "lanes"], ["[iOS] Board is slow", null, "[iOS] Board is slow"], ["Settings: tidy up", null, "Settings: tidy up"],
    ["bug:", null, "bug:"],
  ])("splits %s", (title, type, rest) => expect(splitTitle(title)).toEqual({ type, title: rest }));
  it("goes by GitHub's type, then the labels, then the title, and is otherwise a feature", () => {
    expect(typeOf(issue({ kind: "Bug", labels: ["enhancement"] }))).toBe("BUG");
    expect(typeOf(issue({ title: "fix: x", labels: ["type: feature"] }))).toBe("FEATURE");
    expect(typeOf(issue({ title: "chore: x", labels: ["ui"] }))).toBe("CHORE");
    expect(typeOf(issue())).toBe("FEATURE");
  });
  it("does not trip over a label named like something every object has", () => {
    expect(typeOf(issue({ labels: ["constructor"] }))).toBe("FEATURE");
    expect(labelsOf(["constructor"]).labels).toEqual(["constructor"]);
  });
  it("keeps the prefix when asked, and shortens a title that is too long", () => {
    expect(titleOf("feat: lanes", true)).toBe("feat: lanes");
    expect(titleOf("feat: lanes", false)).toBe("lanes");
    const long = titleOf("a".repeat(256), false);
    expect([long.length, long.endsWith("…")]).toEqual([200, true]);
    expect(titleOf("   ", false)).toBe("Untitled");
  });
});

describe("labels", () => {
  it("leaves out triage and those that only say the type", () =>
    expect(labelsOf(["bug", "Type: Feature", "triage", "needs triage", "docs", " ui ", "ui"])).toEqual({ labels: ["needs triage", "docs", "ui"], dropped: 0 }));
  it("counts what does not fit", () =>
    expect(labelsOf(["x".repeat(31), ...Array.from({ length: 12 }, (_, i) => `l${i}`)])).toMatchObject({ labels: { length: 10 }, dropped: 3 }));
});

describe("status and text", () => {
  it("puts open ones in Backlog, closed ones in Done, and not planned ones in Won't do", () => {
    expect(statusOf({ closed: false, notDone: false })).toEqual({ status: "BACKLOG", wontDo: false });
    expect(statusOf({ closed: true, notDone: false })).toEqual({ status: "DONE", wontDo: false });
    expect(statusOf({ closed: true, notDone: true })).toEqual({ status: "DONE", wontDo: true });
  });
  it("keeps the words, with one kind of line end", () => {
    expect(textOf("a\r\nb\rc\u0000")).toBe("a\nb\nc");
    expect(textOf(null)).toBe("");
  });
  it("splits a long comment between lines, and loses nothing", () => {
    expect(notesOf("short\r\n")).toEqual(["short"]);
    expect(notesOf(" \n ")).toEqual([]);
    expect(notesOf("aaaaaa\nbbbbbb\ncc", 10)).toEqual(["aaaaaa", "bbbbbb\ncc"]);
    expect(notesOf("x".repeat(25), 10).map((n) => n.length)).toEqual([10, 10, 5]);
  });
  it("never cuts an emoji in two", () => {
    const notes = notesOf("😀".repeat(8), 5);
    expect(notes.join("")).toBe("😀".repeat(8));
    expect(notes.every((n) => n.length <= 5 && !/[\ud800-\udbff]$/.test(n))).toBe(true);
  });
});
