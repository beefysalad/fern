import { describe, expect, it } from "vitest";
import { writeNewDraft, type NewTicketDraft } from "./ticket-drafts";
import {
  announcement, boardDrop, boardTickets, columnCards, draftKeyIn, followAfterRender, followAfterSettle, hasUnknown, keyboardMove, matchesTicket, openBlockers, quickAdd,
  spot, visibleTickets,
} from "./ticket-view";
import type { TicketCard, TicketStatus, TicketType } from "./tickets";

function card(number: number, status: TicketStatus, more: Partial<TicketCard> = {}): TicketCard {
  return {
    id: `t${number}`, key: "FERN", number, title: `Ticket ${number}`, status, type: "IDEA", leftOff: "", showOnToday: false, doneAt: null,
    createdAt: "2026-01-01T00:00:00.000Z", steps: null, waitsOn: [], noteCount: 0, updatedAt: "2026-12-24T00:00:00.000Z", wontDo: false, color: null, priority: null, prUrl: null, branch: null, dueDate: null, size: null,
    labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, ...more,
  };
}

const ids = (cards: TicketCard[]) => cards.map((c) => c.id);
/** Visible cards 100 px tall, one under the other. */
const laid = (...list: string[]) => list.map((id, i) => ({ id, middle: i * 100 + 50 }));

it("leaves epics off the board", () => {
  expect(ids(boardTickets([card(1, "DOING", { type: "EPIC" }), card(2, "DOING")]))).toEqual(["t2"]);
});

it("knows what a ticket still waits on, from the list first", () => {
  const waiting = card(3, "NEXT", { blockedBy: [1, 2, 9, 8], waitsOn: [1, 9] });
  expect(openBlockers(waiting, [card(1, "DONE"), card(2, "DOING"), waiting])).toEqual([2, 9]);
});

describe("quickAdd", () => {
  it("takes the type it is given, unless the line names one", () => {
    expect([quickAdd("a", "BUG")?.type, quickAdd("chore: a", "BUG")?.type]).toEqual(["BUG", "CHORE"]);
  });

  it.each<[string, TicketType, string]>([
    ["bug: undo gets stuck", "BUG", "undo gets stuck"],
    ["  BuG :  undo ", "BUG", "undo"],
    ["Feature: dark mode", "FEATURE", "dark mode"],
    ["chore:tidy", "CHORE", "tidy"],
    ["idea: a tile", "IDEA", "a tile"],
    ["a tile on Today", "IDEA", "a tile on Today"],
    ["fix the bug: undo", "IDEA", "fix the bug: undo"],
    ["debug: logs", "IDEA", "debug: logs"],
    ["epic: trips", "IDEA", "epic: trips"],
  ])("reads %j", (text, type, title) => {
    expect(quickAdd(text)).toEqual({ type, title });
  });

  it("asks for a title", () => {
    expect(quickAdd("   ")).toBeNull();
    expect(quickAdd("bug: ")).toBeNull();
  });
});

describe("search and type filter", () => {
  const one = card(12, "BACKLOG", { title: "Undo gets stuck", type: "BUG", branch: "fix/stack", labels: ["mobile"] });
  const two = card(13, "DOING", { title: "Dark mode", type: "FEATURE" });
  const elsewhere = card(20, "NEXT", { title: "Made by an assistant", type: "BUG" });

  it("matches id, title, labels and branch in any case", () => {
    for (const q of ["fern-12", "UNDO", "Mobile", "x/sta", "  undo "]) expect(matchesTicket(one, q)).toBe(true);
    expect(matchesTicket(one, "dark")).toBe(false);
    expect(matchesTicket(one, "")).toBe(true);
  });

  it("filters by type and text", () => {
    expect(ids(visibleTickets([one, two], { query: "dark", found: null }))).toEqual(["t13"]);
  });

  it("adds server results, without showing a ticket twice", () => {
    const found = { query: "stack", tickets: [one, two, elsewhere] };
    expect(ids(visibleTickets([one, two], { query: "stack", found }))).toEqual(["t12", "t13", "t20"]);
  });

  it("keeps the board's copy of a ticket the server found", () => {
    const found = { query: "zz", tickets: [{ ...two, status: "DONE" as const }] };
    expect(visibleTickets([two], { query: "zz", found })).toEqual([two]);
  });

  it("ignores results for another query, and searches locally without any", () => {
    const found = { query: "und", tickets: [elsewhere] };
    expect(ids(visibleTickets([one, two], { query: "undo", found }))).toEqual(["t12"]);
    expect(ids(visibleTickets([one, two], { query: "undo", found: null }))).toEqual(["t12"]);
  });
});

describe("columnCards", () => {
  const done = Array.from({ length: 25 }, (_, i) => card(i + 1, "DONE", { doneAt: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z` }));

  it("shows the 20 most recently finished, or all of them", () => {
    expect(ids(columnCards(done, "DONE", false))).toHaveLength(20);
    expect(columnCards(done, "DONE", false)[0].id).toBe("t25");
    expect(columnCards(done, "DONE", true)).toHaveLength(25);
  });

  it("keeps the given order elsewhere", () => {
    expect(ids(columnCards([card(2, "NEXT"), card(1, "NEXT")], "NEXT", false))).toEqual(["t2", "t1"]);
  });
});

// The column really holds t1, h2, t3, h4, t5; a filter hides h2 and h4.
describe("boardDrop in a filtered column", () => {
  const visible = laid("t1", "t3", "t5");

  it.each([["on itself", 150], ["just above itself", 101], ["just below itself", 199]])("sends nothing for a card dropped %s", (_, y) => {
    expect(boardDrop(visible, y, "t3")).toBeNull();
  });

  it("sends nothing at the ends either", () => {
    expect(boardDrop(visible, 0, "t1")).toBeNull();
    expect(boardDrop(visible, 999, "t5")).toBeNull();
    expect(boardDrop(laid("t1"), 0, "t1")).toBeNull();
  });

  it("places a card by its visible neighbour when the order changes", () => {
    expect(boardDrop(visible, 0, "t3")).toEqual({ before: "t1" });
    expect(boardDrop(visible, 999, "t3")).toEqual({ after: "t5" });
  });

  it("always places a card from another column", () => {
    expect(boardDrop(visible, 120, "x")).toEqual({ before: "t3" });
    expect(boardDrop([], 0, "x")).toBe("top");
  });
});

describe("keyboardMove", () => {
  const cards = [card(1, "NEXT"), card(2, "NEXT"), card(3, "NEXT"), card(4, "BACKLOG"), card(5, "DONE"), card(6, "DONE")];

  it("changes column left and right, stopping at the edges", () => {
    expect(keyboardMove(cards, "t1", "left")).toEqual({ status: "BACKLOG" });
    expect(keyboardMove(cards, "t1", "right")).toEqual({ status: "DOING" });
    expect(keyboardMove(cards, "t4", "left")).toBeNull();
    expect(keyboardMove(cards, "t5", "right")).toBeNull();
    expect(keyboardMove(cards, "t5", "left")).toEqual({ status: "DOING" });
  });

  it("moves past the visible neighbour up and down", () => {
    expect(keyboardMove(cards, "t2", "up")).toEqual({ status: "NEXT", place: { before: "t1" } });
    expect(keyboardMove(cards, "t2", "down")).toEqual({ status: "NEXT", place: { after: "t3" } });
    expect(keyboardMove(cards, "t1", "up")).toBeNull();
    expect(keyboardMove(cards, "t3", "down")).toBeNull();
  });

  it("does nothing up or down in Done", () => {
    expect(keyboardMove(cards, "t5", "down")).toBeNull();
    expect(keyboardMove(cards, "t6", "up")).toBeNull();
  });

  it("does nothing for a card that is not there", () => {
    expect(keyboardMove(cards, "nope", "up")).toBeNull();
  });
});

describe("announcement", () => {
  const cards = [card(12, "NEXT"), card(1, "DOING"), card(2, "DOING"), card(3, "DOING")];

  it("says where the card landed", () => {
    expect(announcement(cards, "t12", { status: "DOING", place: { after: "t1" } })).toBe("FERN-12 moved to Doing, 2 of 4");
    expect(announcement(cards, "t12", { status: "DOING" })).toBe("FERN-12 moved to Doing, 1 of 4");
    expect(announcement(cards, "t2", { status: "DOING", place: { after: "t3" } })).toBe("FERN-2 moved to Doing, 3 of 3");
  });

  it("is empty for a card that is not there", () => {
    expect(announcement(cards, "nope", { status: "DOING" })).toBe("");
  });
});

describe("following a moved card with focus", () => {
  const before = [card(1, "NEXT"), card(2, "NEXT"), card(3, "DOING")];
  const moved = [card(2, "NEXT"), card(1, "DOING"), card(3, "DOING")];
  const follow = { id: "t1", control: "a", home: spot(before, "t1"), failed: false };

  it("waits until the card is drawn somewhere else, then stops", () => {
    expect(followAfterRender(follow, before)).toEqual(follow);
    expect(followAfterRender(follow, moved)).toBeNull();
  });

  it("is over once the move is saved, even if the card was never drawn elsewhere", () => {
    expect(followAfterSettle(follow, moved, true)).toBeNull();
    expect(followAfterSettle(follow, before, true)).toBeNull();
  });

  it("waits for a failed move's card to come back, for one drawing only", () => {
    const failed = followAfterSettle(follow, moved, false);
    expect(failed).toEqual({ ...follow, failed: true });
    expect(followAfterRender(failed!, before)).toBeNull();
  });

  it("is over when a failed move's card is already back", () => {
    expect(followAfterSettle(follow, before, false)).toBeNull();
  });
});

describe("hasUnknown", () => {
  const board = [card(1, "NEXT")];

  it("says when a search found a ticket the board does not have", () => {
    expect(hasUnknown({ query: "x", tickets: [card(1, "NEXT"), card(2, "NEXT")] }, board)).toBe(true);
    expect(hasUnknown({ query: "x", tickets: [card(1, "DONE")] }, board)).toBe(false);
    expect(hasUnknown(null, board)).toBe(false);
  });
});

describe("draftKeyIn", () => {
  function memory() {
    const values = new Map<string, string>();
    return {
      values,
      get length() { return values.size; },
      key: (i: number) => [...values.keys()][i] ?? null,
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => void values.set(k, v),
      removeItem: (k: string) => void values.delete(k),
    };
  }
  const draft: NewTicketDraft = { key: "FERN", projectId: "p1", title: "Half", description: "", type: "IDEA", status: "BACKLOG", showOnToday: false, fields: {}, at: 0 };

  it("names the project of the draft", () => {
    const store = memory();
    writeNewDraft(store, "u1", { ...draft, at: Date.now() });
    expect(draftKeyIn(store, "u1")).toBe("FERN");
    expect(draftKeyIn(store, "u2")).toBe("");
  });

  it("removes nothing, even an expired draft, because it is read while drawing", () => {
    const store = memory();
    writeNewDraft(store, "u1", draft);
    expect(draftKeyIn(store, "u1")).toBe("");
    expect(store.values.size).toBe(1);
  });
});
