import { expect, it } from "vitest";
import { historyOf, type Tracked } from "./ticket-history";

const none: Tracked = {
  type: "BUG", priority: null, size: null, parent: null, labels: [], startDate: null, dueDate: null, shipsIn: null, environment: null,
  branch: null, prUrl: null, issueUrl: null, linkUrl: null, blockedBy: [], relatesTo: [],
};
const of = (before: Partial<Tracked>, after: Partial<Tracked>) => historyOf("FERN", { ...none, ...before }, { ...none, ...after });

it("says nothing when nothing changed", () => {
  const same = { labels: ["ui"], blockedBy: [1, 2], priority: "LOW" as const };
  expect(of(same, { ...same, labels: ["ui"], blockedBy: [1, 2] })).toEqual([]);
});

it.each<[Partial<Tracked>, Partial<Tracked>, string[]]>([
  [{ priority: "HIGH" }, { priority: "URGENT" }, ["Priority changed from High to Urgent"]],
  [{}, { dueDate: "2027-01-03" }, ["Due date set to Jan 3, 2027"]],
  [{ size: "SMALL" }, {}, ["Size removed"]],
  [{ labels: ["ui"] }, { labels: ["ui", "sync"] }, ["Labels changed from ui to ui, sync"]],
  [{}, { parent: 4 }, ["Epic or parent set to FERN-4"]],
  [{ blockedBy: [1] }, { blockedBy: [1, 2] }, ["Blocked by FERN-2 added"]],
  [{ relatesTo: [9] }, {}, ["Related to FERN-9 removed"]],
  [{}, { prUrl: "https://github.com/a/b/pull/12" }, ["Pull request set to #12"]],
  [{}, { issueUrl: "https://github.com/a/b/issues/185" }, ["GitHub issue set to #185"]],
  [{ shipsIn: "1.2" }, { shipsIn: "1.3" }, ["Version changed from 1.2 to 1.3"]],
  [{ type: "BUG" }, { type: "EPIC", priority: "LOW" }, ["Type changed from Bug to Epic", "Priority set to Low"]],
])("puts %j to %j in words", (before, after, lines) => {
  expect(of(before, after)).toEqual(lines);
});
