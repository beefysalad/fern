import { describe, expect, it } from "vitest";
import type { IssueRow } from "./github-issues";
import { choose, findIssues, issueCard, toImport } from "./issue-choices";

const issue = (number: number, over: Partial<IssueRow> = {}): IssueRow => ({
  number, title: `Issue ${number}`, closed: false, notDone: false, kind: null, labels: [], author: "ana", comments: 0, createdAt: "2026-10-01T08:00:00Z", tooLong: false, ...over,
});

describe("choices for an import", () => {
  it("start from the issue", () => {
    expect(toImport(issueCard(issue(4, { title: "[Bug] Slow", closed: true, notDone: true, labels: ["ui"] }), false))).toEqual({ number: 4, status: "DONE", wontDo: true, type: "BUG", priority: null, labels: ["ui"] });
  });
  it("keep earlier changes, and leave Won't do when the status changes", () => {
    const row = issue(4, { closed: true, notDone: true });
    let { choices } = choose({}, [issueCard(row, false)], { field: "priority", value: "HIGH" });
    ({ choices } = choose(choices, [issueCard(row, false, choices["4"])], { field: "status", value: "NEXT" }));
    expect(toImport(issueCard(row, false, choices["4"]))).toMatchObject({ status: "NEXT", wontDo: false, priority: "HIGH" });
    ({ choices } = choose(choices, [issueCard(row, false, choices["4"])], { field: "status", value: "WONT_DO" }));
    expect(choices["4"]).toMatchObject({ status: "DONE", wontDo: true });
  });
  it("change nothing when a label does not fit", () => {
    const full = issueCard(issue(1, { labels: Array.from({ length: 10 }, (_, i) => `l${i}`) }), false);
    expect(choose({}, [issueCard(issue(2), false), full], { field: "label", value: "more", on: true })).toEqual({ choices: {}, message: "A ticket has at most 10 labels" });
    expect(choose({}, [issueCard(issue(2), false)], { field: "label", value: "x".repeat(31), on: true }).message).toContain("30 characters");
  });
  it("are found by number, title, label and author", () => {
    const rows = [issue(12, { labels: ["db"] }), issue(3, { closed: true, author: "bo" })];
    const numbers = (show: "open" | "closed" | "all", query: string) => findIssues(rows, show, query).map((r) => r.number);
    expect([numbers("open", ""), numbers("closed", ""), numbers("all", "issue"), numbers("all", "#12"), numbers("all", "DB ana"), numbers("open", "bo")]).toEqual([[12], [3], [12, 3], [12], [12], []]);
  });
});
