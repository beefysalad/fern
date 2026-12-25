import { describe, expect, it } from "vitest";
import {
  BLANK_SETUP, clearSetups, epicOf, filterCount, laneFields, laneMove, lanesOf, NO_FILTERS, passes, readSetup, usableFilters, writeSetup, type BoardSetup,
} from "./board-view";
import type { DraftStore } from "./page-drafts";
import type { TicketCard } from "./tickets";

const card = (number: number, more: Partial<TicketCard> = {}): TicketCard => ({
  id: `t${number}`, key: "FERN", number, title: `Ticket ${number}`, status: "BACKLOG", type: "IDEA", leftOff: "", showOnToday: false, doneAt: null, noteCount: 0, updatedAt: "2026-12-24T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z", steps: null, waitsOn: [], wontDo: false, color: null, priority: null, prUrl: null, branch: null, dueDate: null, size: null,
  labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, ...more,
});
// Epics 1 and 2; 3 is in 1; 4 is a part of 3; 5 is in no epic; 6 is a part of 5.
const all = [
  card(1, { type: "EPIC", title: "Money" }), card(2, { type: "EPIC", title: "Trips" }), card(3, { parent: 1, priority: "HIGH", labels: ["ux"] }), card(4, { parent: 3, type: "BUG" }),
  card(5, { labels: ["api"] }), card(6, { parent: 5 }),
];
const work = all.slice(2);
const of = (number: number) => all.find((t) => t.number === number)!;

function store(): DraftStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

it("finds the epic of a ticket and of its sub-tickets, and none for a parent that is gone", () => {
  expect([3, 4, 5, 6].map((n) => epicOf(of(n), all)?.number ?? null)).toEqual([1, 1, null, null]);
  expect(epicOf(card(9, { parent: 77 }), all)).toBeNull();
});

describe("filters", () => {
  const shown = (filters: Partial<typeof NO_FILTERS>) => all.filter((t) => passes(t, { ...NO_FILTERS, ...filters }, all)).map((t) => t.number);
  it("narrow by type, priority, label and epic, any of each and all kinds together", () => {
    expect(shown({})).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shown({ types: ["BUG"] })).toEqual([4]);
    expect(shown({ priorities: ["HIGH", "NONE"], types: ["IDEA"] })).toEqual([3, 5, 6]);
    expect(shown({ labels: ["ux", "api"] })).toEqual([3, 5]);
    expect(shown({ epics: [1] })).toEqual([1, 3, 4]);
    expect(shown({ epics: [0], types: ["IDEA"] })).toEqual([5, 6]);
    expect(shown({ epics: [1], labels: ["api"] })).toEqual([]);
  });
  it("forget a label or epic that no ticket has any more, so nothing is hidden by a filter you cannot see", () => {
    expect(usableFilters({ ...NO_FILTERS, labels: ["ux", "gone"], epics: [0, 1, 5, 99] }, all)).toEqual({ ...NO_FILTERS, labels: ["ux"], epics: [0, 1] });
    expect(filterCount({ types: ["BUG"], priorities: [], labels: ["ux", "api"], epics: [] })).toBe(3);
  });
});

describe("lanes", () => {
  const drawn = (group: "epic" | "priority" | "type", tickets: TicketCard[], narrowed = false) => lanesOf(group, tickets, all, narrowed).map((l) => [l.id, l.name, l.tickets.map((t) => t.number)]);
  it("group by epic, sub-tickets with their parent's, and those without one last", () => {
    expect(drawn("epic", work)).toEqual([["1", "Money", [3, 4]], ["2", "Trips", []], ["0", "No epic", [5, 6]]]);
  });
  it("group by priority and type in their usual order", () => {
    expect(drawn("priority", work, true)).toEqual([["HIGH", "High", [3]], ["NONE", "No priority", [4, 5, 6]]]);
    expect(drawn("type", work, true)).toEqual([["BUG", "Bug", [4]], ["IDEA", "Idea", [3, 5, 6]]]);
  });
  it("show empty lanes to drop in, but not while a filter or search is on, nor a finished epic", () => {
    expect(drawn("priority", work)).toHaveLength(5);
    expect(drawn("epic", [of(3)], true).map(([id]) => id)).toEqual(["1"]);
    const done = all.map((t) => (t.number === 2 ? { ...t, status: "DONE" as const } : t));
    expect(lanesOf("epic", work, done, false).map((l) => l.id)).toEqual(["1", "0"]);
  });
  it("say what a new ticket made in one gets", () => {
    expect([laneFields("epic", "2"), laneFields("epic", "0"), laneFields("priority", "NONE"), laneFields("priority", "LOW"), laneFields("type", "BUG"), laneFields("", "")])
      .toEqual([{ parent: 2 }, { parent: null }, { priority: null }, { priority: "LOW" }, { type: "BUG" }, {}]);
  });
  it("change the field a card is dropped on, and nothing in its own lane", () => {
    expect(laneMove(of(3), "2", "epic", all)).toEqual({ fields: { parent: 2 } });
    expect(laneMove(of(3), "0", "epic", all)).toEqual({ fields: { parent: null } });
    expect(laneMove(of(3), "1", "epic", all)).toEqual({ fields: null });
    expect(laneMove(of(3), "URGENT", "priority", all)).toEqual({ fields: { priority: "URGENT" } });
    expect(laneMove(of(4), "BUG", "type", all)).toEqual({ fields: null });
    expect(laneMove(of(4), "", "", all)).toEqual({ fields: null });
  });
  it("refuse a sub-ticket in another epic, as it follows its parent", () => {
    expect(laneMove(of(4), "1", "epic", all)).toEqual({ fields: null });
    expect(laneMove(of(4), "2", "epic", all)).toEqual({ refused: "FERN-4 is part of FERN-3, so it stays in the same epic. Move FERN-3 instead." });
    expect(laneMove(of(6), "1", "epic", all)).toEqual({ refused: expect.stringContaining("part of FERN-5") });
    expect(laneMove(of(4), "LOW", "priority", all)).toEqual({ fields: { priority: "LOW" } });
  });
});

describe("what a project's board remembers", () => {
  const setup: BoardSetup = { view: "list", group: "epic", hidden: ["labels"], shut: ["epic:1"], listGroup: "status" as const, sort: null, filters: { types: ["BUG"], priorities: ["NONE"], labels: ["ux"], epics: [0] } };
  it("is kept per person and project", () => {
    const s = store();
    writeSetup(s, "u1", "p1", setup);
    expect(readSetup(s, "u1", "p1")).toEqual(setup);
    expect([readSetup(s, "u1", "p2"), readSetup(s, "u2", "p1")]).toEqual([BLANK_SETUP, BLANK_SETUP]);
  });
  it("starts afresh from what it cannot read, and survives a browser that refuses storage", () => {
    const s = store();
    writeSetup(s, "u1", "p1", setup);
    const key = [...s.map.keys()][0];
    for (const bad of ["{", "null", '{"view":"x"}']) {
      s.map.set(key, bad);
      expect(readSetup(s, "u1", "p1")).toEqual(BLANK_SETUP);
    }
    s.map.set(key, JSON.stringify({ ...setup, group: "nope", filters: { types: ["OLD"] } }));
    expect(readSetup(s, "u1", "p1")).toEqual({ ...setup, group: "", filters: NO_FILTERS });
    const no: DraftStore = { ...s, length: 0, getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
    expect(() => writeSetup(no, "u1", "p1", setup)).not.toThrow();
    expect(readSetup(no, "u1", "p1")).toEqual(BLANK_SETUP);
  });
  it("is cleared on sign-out, and nothing else is", () => {
    const s = store();
    s.setItem("other", "1");
    writeSetup(s, "u1", "p1", setup);
    writeSetup(s, "u1", "p2", setup);
    clearSetups(s);
    expect([...s.map.keys()]).toEqual(["other"]);
  });
});
