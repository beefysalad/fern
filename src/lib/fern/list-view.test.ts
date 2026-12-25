import { describe, expect, it } from "vitest";
import { BLANK_SETUP, readSetup, writeSetup } from "./board-view";
import { bulkEdit, common, listGroups, nextSort, pickRange, sortTickets } from "./list-view";
import type { TicketCard } from "./tickets";

const card = (number: number, over: Partial<TicketCard> = {}): TicketCard => ({
  id: `t${number}`, key: "FERN", number, title: `Ticket ${number}`, status: "BACKLOG", type: "IDEA", leftOff: "", showOnToday: false, doneAt: null, noteCount: 0,
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", steps: null, waitsOn: [], wontDo: false, color: null, priority: null, prUrl: null, branch: null,
  dueDate: null, startDate: null, size: null, labels: [], blockedBy: [], relatesTo: [], parent: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, ...over,
});
const numbers = (tickets: TicketCard[]) => tickets.map((t) => t.number);
const done = (number: number, day: number) => card(number, { status: "DONE", doneAt: `2026-11-${String(day).padStart(2, "0")}T00:00:00.000Z` });

describe("sorting the list", () => {
  it("keeps the board's order without a sort", () => {
    expect(numbers(sortTickets([done(4, 1), card(3, { status: "DOING" }), card(2), done(5, 2), card(1)], null, []))).toEqual([2, 1, 3, 5, 4]);
  });
  it("puts empty fields last both ways", () => {
    const cards = [card(1), card(2, { dueDate: "2026-12-31", priority: "LOW" }), card(3, { dueDate: "2026-12-26", priority: "URGENT" })];
    expect(numbers(sortTickets(cards, { by: "due", down: false }, cards))).toEqual([3, 2, 1]);
    expect(numbers(sortTickets(cards, { by: "due", down: true }, cards))).toEqual([2, 3, 1]);
    expect(numbers(sortTickets(cards, { by: "priority", down: true }, cards))).toEqual([3, 2, 1]);
    expect(numbers(sortTickets(cards, { by: "number", down: true }, cards))).toEqual([3, 2, 1]);
  });
  it("goes one way, the other, then off", () => {
    expect(nextSort(null, "due")).toEqual({ by: "due", down: false });
    expect(nextSort({ by: "due", down: false }, "due")).toEqual({ by: "due", down: true });
    expect(nextSort({ by: "due", down: true }, "due")).toBeNull();
    expect(nextSort({ by: "due", down: true }, "updated")).toEqual({ by: "updated", down: true });
  });
});

describe("the groups of the list", () => {
  const plain = { group: "status" as const, sort: null, allDone: false, narrowed: false };
  it("leaves out empty statuses, epics and older finished tickets", () => {
    const cards = [card(1), card(2, { type: "EPIC" }), ...Array.from({ length: 22 }, (_, i) => done(i + 10, i + 1))];
    const { groups, hiddenDone } = listGroups(cards, cards, plain);
    expect(groups.map((g) => [g.name, g.tickets.length])).toEqual([["Backlog", 1], ["Done", 20]]);
    expect(groups[1].tickets[0].number).toBe(31);
    expect(hiddenDone).toBe(2);
    expect(listGroups(cards, cards, { ...plain, allDone: true })).toMatchObject({ hiddenDone: 0, groups: [{}, { tickets: { length: 22 } }] });
  });
  it("heads each epic's tickets with it, also an epic that is empty", () => {
    const cards = [card(1, { type: "EPIC" }), card(2, { type: "EPIC" }), card(3, { parent: 1 })];
    const by = (narrowed: boolean, visible = cards) => listGroups(visible, cards, { ...plain, group: "epic", narrowed }).groups.map((g) => [g.id, numbers(g.tickets)]);
    expect(by(false)).toEqual([["1", [3]], ["2", []]]);
    expect(by(true, [cards[2]])).toEqual([["1", [3]]]);
    expect(by(true, [cards[1]])).toEqual([["2", []]]);
  });
});

describe("picking rows", () => {
  const order = ["a", "b", "c", "d"];
  it("takes one, or with Shift all from the last one", () => {
    expect([...pickRange(order, new Set(), "b", null, true)]).toEqual(["b"]);
    expect([...pickRange(order, new Set(["b"]), "d", "b", true)]).toEqual(["b", "c", "d"]);
    expect([...pickRange(order, new Set(["b", "c", "d"]), "b", "d", true)]).toEqual([]);
    expect([...pickRange(order, new Set(["b"]), "d", "b", false)]).toEqual(["b", "d"]);
  });
});

describe("one edit on many tickets", () => {
  it("leaves alone what is that way already", () => {
    const cards = [card(1, { priority: "HIGH" }), card(2), card(3)];
    expect(bulkEdit(cards, { field: "priority", value: "HIGH" })).toEqual({
      changes: [{ id: "t2", number: 2, patch: { priority: "HIGH" } }, { id: "t3", number: 3, patch: { priority: "HIGH" } }], message: "2 tickets set to High priority",
    });
    expect(bulkEdit(cards, { field: "priority", value: null })).toMatchObject({ changes: [{ number: 1 }], message: "FERN-1 set to no priority" });
  });
  it("moves so that the order on screen stays", () => {
    const { changes, message } = bulkEdit([card(1), card(2, { status: "DOING" }), card(3)], { field: "status", value: "DOING" });
    expect(changes).toEqual([{ id: "t3", number: 3, move: { status: "DOING" } }, { id: "t1", number: 1, move: { status: "DOING" } }]);
    expect(message).toBe("2 tickets moved to Doing");
    expect(bulkEdit([card(1)], { field: "status", value: "WONT_DO" })).toMatchObject({ changes: [{ move: { status: "DONE", wontDo: true } }], message: "FERN-1 closed as Won't do" });
  });
  it("adds or takes off one label and keeps the others", () => {
    const cards = [card(1, { labels: ["ui"] }), card(2, { labels: ["ui", "speed"] })];
    expect(bulkEdit(cards, { field: "label", value: "speed", on: true }).changes).toEqual([{ id: "t1", number: 1, label: { name: "speed", on: true } }]);
    expect(bulkEdit(cards, { field: "label", value: "ui", on: false }).changes.map((c) => c.label)).toEqual([{ name: "ui", on: false }, { name: "ui", on: false }]);
  });
  it("keeps a sub-ticket under its ticket when both are picked", () => {
    const { changes } = bulkEdit([card(1), card(2, { parent: 1 }), card(3, { parent: 9 })], { field: "parent", value: 5 });
    expect(changes.map((c) => c.number)).toEqual([1, 3]);
  });
  it("knows what they have in common", () => {
    const cards = [card(1), card(2, { size: "SMALL" })];
    expect(common(cards, (t) => t.priority)).toBeNull();
    expect(common(cards, (t) => t.size)).toBeUndefined();
  });
});

it("reads what was remembered before the list had groups", () => {
  const store = new Map<string, string>();
  const storage = { get length() { return store.size; }, key: (i: number) => [...store.keys()][i], getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const { hidden, shut, filters } = BLANK_SETUP;
  const old = { view: "list" as const, group: "epic" as const, hidden, shut, filters };
  storage.setItem("fern.board.u.p", JSON.stringify(old));
  expect(readSetup(storage, "u", "p")).toEqual({ ...old, listGroup: "status", sort: null });
  const next = { ...BLANK_SETUP, view: "timeline" as const, listGroup: "" as const, sort: { by: "due" as const, down: true } };
  writeSetup(storage, "u", "p", next);
  expect(readSetup(storage, "u", "p")).toEqual(next);
});
