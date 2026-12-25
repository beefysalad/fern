import { describe, expect, it } from "vitest";
import {
  PROJECT_COLORS, STATUSES, TEMPLATES, TICKET_LIMITS, TYPES, WORK_TYPES,
  flowLabelOf, issueNumber, parseRef, placeCard, prNumber, projectInputSchema, projectPatchSchema, refOf, sortColumn, suggestKey,
  ticketInputSchema, ticketPatchSchema, type TicketCard, type TicketStatus,
} from "./tickets";

const card = (id: string, status: TicketStatus, more: Partial<TicketCard> = {}): TicketCard => ({
  id, key: "FERN", number: 1, title: id, status, type: "IDEA", leftOff: "", showOnToday: false, doneAt: null,
  createdAt: "2026-12-24T00:00:00.000Z", steps: null, waitsOn: [], noteCount: 0, updatedAt: "2026-12-24T00:00:00.000Z", wontDo: false, color: null, priority: null, prUrl: null, branch: null, dueDate: null,
  size: null, labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, ...more,
});
const message = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message;

describe("constants", () => {
  it("holds the limits and choices", () => {
    expect(TICKET_LIMITS).toMatchObject({
      projectName: 40, projectDescription: 500, title: 200, description: 20000, leftOff: 500, branch: 200, labels: 10, label: 30,
      shipsIn: 40, environment: 120, activity: 10000, links: 20, deletedDays: 30, doneShown: 20, doingNudge: 2, url: 2000, pageId: 100,
    });
    expect(TICKET_LIMITS.key.test("FERN")).toBe(true);
    expect(TICKET_LIMITS.key.test("FERNAN")).toBe(false);
    expect(STATUSES.map((s) => s.label)).toEqual(["Backlog", "Next", "Doing", "Done"]);
    expect(TYPES.map((t) => t.value)).toEqual(["BUG", "FEATURE", "IDEA", "CHORE", "EPIC"]);
    expect(WORK_TYPES.map((t) => t.value)).toEqual(["BUG", "FEATURE", "IDEA", "CHORE"]);
    expect(PROJECT_COLORS).toEqual(["#7a2fc2", "#2383e2", "#0f7b6c", "#d9730d", "#c2407a", "#b08900"]);
    expect(TEMPLATES).toEqual({
      BUG: "## What happens\n\n\n## Steps\n1. \n2. \n\n## What should happen\n",
      FEATURE: "## Why I want this\n\n\n## Done when\n- [ ] \n- [ ] \n",
      IDEA: "## The idea\n\n\n## Worth it if\n",
      CHORE: "## What needs doing\n- [ ] \n",
      EPIC: "## Goal\n\n\n## In scope\n- \n",
    });
  });
});

describe("suggestKey", () => {
  it.each([["Recipe box", "RB"], ["Fern", "FERN"], ["Portfolio", "PORT"], ["New", ""], ["日記", ""], ["A", ""]])("%s gives %j", (name, key) => {
    expect(suggestKey(name)).toBe(key);
  });
  it("takes at most four initials, as the mockup does, and ignores punctuation inside a word", () => {
    expect(suggestKey("one two three four five six")).toBe("OTTF");
    expect(suggestKey("Tom's app")).toBe("TA");
  });
});

describe("refs", () => {
  it("writes and reads them", () => {
    expect(refOf({ key: "FERN", number: 12 })).toBe("FERN-12");
    expect(parseRef(" fern-12 ")).toEqual({ key: "FERN", number: 12 });
  });
  it.each(["FERN-0", "FERN12", "FERN-12x", "F-1", "FERN-99999999999"])("refuses %s", (text) => {
    expect(parseRef(text)).toBeNull();
  });
});

describe("prNumber", () => {
  it("reads a pull request link", () => {
    expect(prNumber("https://github.com/a/b/pull/61")).toBe(61);
    expect(prNumber("https://github.com/a/b/pull/61/files")).toBe(61);
  });
  it.each(["https://github.com/a/b/issues/61", "http://github.com/a/b/pull/61", "https://github.com.evil.com/a/b/pull/1", "https://github.com/a/b/pull/61x"])("refuses %s", (url) => {
    expect(prNumber(url)).toBeNull();
  });
});

describe("project schemas", () => {
  const input = { key: "FERN", name: " Fern ", color: "#7a2fc2" };
  it("trims, and turns empty optional text into null", () => {
    expect(projectInputSchema.parse({ ...input, description: "  ", repoUrl: " https://github.com/a/b " }))
      .toEqual({ key: "FERN", name: "Fern", color: "#7a2fc2", description: null, repoUrl: "https://github.com/a/b" });
  });
  it.each([
    [{ key: "NEW" }], [{ key: "fern" }], [{ key: "F" }], [{ name: " " }], [{ name: "a".repeat(41) }], [{ color: "#000000" }],
    [{ description: "a".repeat(501) }], [{ repoUrl: "ftp://x.test" }], [{ name: "a\u0000" }], [{ nextNumber: 4 }],
  ])("refuses %j", (bad) => {
    expect(projectInputSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  });
  it("patches only what is named, parks, and never changes the key", () => {
    expect(projectPatchSchema.parse({ parked: true })).toEqual({ parked: true });
    expect(projectPatchSchema.parse({ pinned: false })).toEqual({ pinned: false });
    expect(message(projectPatchSchema.safeParse({ key: "ABC" }))).toBe("Unknown field: key");
  });
});

describe("ticket schemas", () => {
  it("takes a title alone", () => {
    expect(ticketInputSchema.parse({ title: " Undo sticks " })).toEqual({ title: "Undo sticks" });
  });
  it("keeps the description exactly as typed", () => {
    const description = "  - [ ] a\r\n\n";
    expect(ticketInputSchema.parse({ title: "t", description }).description).toBe(description);
  });
  it("takes status and optional fields on create", () => {
    const input = { title: "t", type: "BUG", status: "DOING", showOnToday: true, priority: "HIGH", size: "SMALL", dueDate: "2026-12-31", blockedBy: [3] };
    expect(ticketInputSchema.parse(input)).toEqual(input);
  });
  it.each([[{ title: " " }], [{ title: "a".repeat(201) }], [{ title: "a\u0000" }], [{ description: "a".repeat(20001) }], [{ description: "\u0000" }], [{ leftOff: "x" }]])("refuses %j on create", (bad) => {
    expect(ticketInputSchema.safeParse({ title: "t", ...bad }).success).toBe(false);
  });
  it.each([
    [{ labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }], [{ labels: ["a".repeat(31)] }], [{ labels: [" "] }],
    [{ linkUrl: "javascript:alert(1)" }], [{ prUrl: "javascript:alert(1)" }], [{ prUrl: "https://github.com/a/b/issues/1" }],
    [{ linkUrl: `https://x.test/${"a".repeat(2000)}` }], [{ linkUrl: "https://x.test/a b" }],
    [{ branch: "a".repeat(201) }], [{ shipsIn: "a".repeat(41) }], [{ environment: "a".repeat(121) }], [{ branch: "a\u0000" }],
    [{ dueDate: "2026-02-30" }], [{ dueDate: "tomorrow" }], [{ blockedBy: [0] }], [{ blockedBy: [1.5] }], [{ size: "HUGE" }],
    [{ status: "DONE" }], [{ title: "x" }], [{ description: "x" }], [{ leftOff: "x" }],
  ])("patch refuses %j", (bad) => {
    expect(ticketPatchSchema.safeParse(bad).success).toBe(false);
  });
  it("bounds the blocking number and the page id", () => {
    expect(ticketPatchSchema.safeParse({ blockedBy: [2147483647], pageId: "a".repeat(100) }).success).toBe(true);
    expect(message(ticketPatchSchema.safeParse({ blockedBy: [2147483648] }))).toBe("Blocked by must be a ticket number");
    expect(message(ticketPatchSchema.safeParse({ pageId: "a".repeat(101) }))).toBe("A page is at most 100 characters");
    expect(message(ticketPatchSchema.safeParse({ shipsIn: "a".repeat(41) }))).toBe("A version is at most 40 characters");
    expect(message(ticketPatchSchema.safeParse({ environment: "a".repeat(121) }))).toBe("An environment is at most 120 characters");
  });
  it("trims labels and drops repeats", () => {
    expect(ticketPatchSchema.parse({ labels: [" mobile", "mobile ", "sync"] })).toEqual({ labels: ["mobile", "sync"] });
  });
  it("changes only the fields named, and empty or null clears", () => {
    expect(ticketPatchSchema.parse({ branch: "  ", dueDate: "", linkUrl: null, priority: null, shipsIn: " v1 " }))
      .toEqual({ branch: null, dueDate: null, linkUrl: null, priority: null, shipsIn: "v1" });
  });
  it("answers in short plain sentences", () => {
    expect(message(ticketPatchSchema.safeParse({ status: "DONE" }))).toBe("Unknown field: status");
    expect(message(ticketPatchSchema.safeParse({ branch: 4 }))).toBe("A branch must be text");
    expect(message(ticketPatchSchema.safeParse({ type: "STORY" }))).toBe("Type must be Bug, Feature, Idea, Chore or Epic");
    expect(message(ticketInputSchema.safeParse({}))).toBe("A title must be text");
  });
});

describe("the fields of the redesign", () => {
  it("reads a GitHub issue link, and refuses another one", () => {
    expect(issueNumber("https://github.com/a/b/issues/185")).toBe(185);
    expect(issueNumber("https://github.com/a/b/pull/185")).toBeNull();
    expect(ticketPatchSchema.parse({ issueUrl: "https://github.com/a/b/issues/7" })).toEqual({ issueUrl: "https://github.com/a/b/issues/7" });
    expect(message(ticketPatchSchema.safeParse({ issueUrl: "https://github.com/a/b/pull/7" }))).toBe("A GitHub issue link looks like https://github.com/owner/repo/issues/1");
  });
  it("wants dates in order", () => {
    const late = { startDate: "2026-12-02", dueDate: "2026-12-01" };
    for (const result of [ticketPatchSchema.safeParse(late), ticketInputSchema.safeParse({ title: "a", ...late })]) {
      expect(message(result)).toBe("The start date is after the due date");
    }
    expect(ticketPatchSchema.safeParse({ startDate: "2026-12-01", dueDate: "2026-12-01" }).success).toBe(true);
  });
  it("takes lists of ticket numbers without repeats, up to 20", () => {
    expect(ticketPatchSchema.parse({ blockedBy: [2, 3, 2], relatesTo: [], parent: 4 })).toEqual({ blockedBy: [2, 3], relatesTo: [], parent: 4 });
    expect(message(ticketPatchSchema.safeParse({ relatesTo: Array.from({ length: 21 }, (_, i) => i + 1) }))).toBe("A ticket can have at most 20 links");
    expect(message(ticketPatchSchema.safeParse({ parent: 0 }))).toBe("Epic or parent must be a ticket number");
  });
  it("only creates a Done ticket as Won't do", () => {
    expect(message(ticketInputSchema.safeParse({ title: "a", wontDo: true }))).toBe("Only a ticket in Done can be Won't do");
    expect(ticketInputSchema.safeParse({ title: "a", wontDo: true, status: "DONE" }).success).toBe(true);
  });
  it("keeps Won't do while a card stays in Done, and only then", () => {
    const cards = [card("a", "DONE", { wontDo: true, doneAt: "2026-12-24T00:00:00.000Z" }), card("b", "NEXT")];
    expect(placeCard(cards, "a", "DONE", "top").find((c) => c.id === "a")!.wontDo).toBe(true);
    expect(placeCard(cards, "a", "NEXT", "top").find((c) => c.id === "a")!.wontDo).toBe(false);
    expect(placeCard(cards, "a", "DONE", "top", false).find((c) => c.id === "a")!.wontDo).toBe(false);
    expect(placeCard(cards, "b", "DONE", "top", true).find((c) => c.id === "b")!.wontDo).toBe(true);
  });
});

describe("sortColumn", () => {
  it("keeps the server order, except Done which is newest finished first", () => {
    const cards = [card("a", "NEXT"), card("b", "DONE", { doneAt: "2026-12-01T00:00:00.000Z" }), card("c", "NEXT"), card("d", "DONE", { doneAt: "2026-12-02T00:00:00.000Z" })];
    expect(sortColumn(cards, "NEXT").map((c) => c.id)).toEqual(["a", "c"]);
    expect(sortColumn(cards, "DONE").map((c) => c.id)).toEqual(["d", "b"]);
  });
});

describe("placeCard", () => {
  const cards = [card("a", "NEXT"), card("b", "NEXT"), card("c", "NEXT"), card("d", "DOING")];
  const ids = (list: TicketCard[], status: TicketStatus) => sortColumn(list, status).map((c) => c.id);

  it("places at the top, before and after", () => {
    expect(ids(placeCard(cards, "c", "NEXT", "top"), "NEXT")).toEqual(["c", "a", "b"]);
    expect(ids(placeCard(cards, "c", "NEXT", { before: "b" }), "NEXT")).toEqual(["a", "c", "b"]);
    expect(ids(placeCard(cards, "a", "NEXT", { after: "b" }), "NEXT")).toEqual(["b", "a", "c"]);
  });
  it("moves across columns", () => {
    const moved = placeCard(cards, "a", "DOING", { after: "d" });
    expect(ids(moved, "DOING")).toEqual(["d", "a"]);
    expect(ids(moved, "NEXT")).toEqual(["b", "c"]);
  });
  it("goes to the top when the neighbour is missing or in another column", () => {
    expect(ids(placeCard(cards, "c", "NEXT", { before: "gone" }), "NEXT")).toEqual(["c", "a", "b"]);
    expect(ids(placeCard(cards, "a", "DOING", { after: "b" }), "DOING")).toEqual(["a", "d"]);
  });
  it("works for an empty column", () => {
    expect(ids(placeCard(cards, "a", "BACKLOG", "top"), "BACKLOG")).toEqual(["a"]);
  });
  it("keeps the other cards, and does not change the list given", () => {
    const moved = placeCard(cards, "c", "NEXT", "top");
    for (const other of cards.filter((c) => c.id !== "c")) expect(moved.find((c) => c.id === other.id)).toBe(other);
    expect(cards.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
    expect(placeCard(cards, "gone", "DONE", "top")).toBe(cards);
  });
  it("sets and clears doneAt the way the server does", () => {
    const today = [card("a", "DOING", { showOnToday: true })];
    const [done] = placeCard(today, "a", "DONE", "top");
    expect(done.doneAt).not.toBeNull();
    expect(done.showOnToday).toBe(false);
    const old = [card("a", "DONE", { doneAt: "2026-12-01T00:00:00.000Z" })];
    expect(placeCard(old, "a", "DONE", "top")[0].doneAt).toBe("2026-12-01T00:00:00.000Z");
    expect(placeCard(old, "a", "NEXT", "top")[0]).toMatchObject({ status: "NEXT", doneAt: null });
  });
});

it("names a Flow session after a ticket within 120 characters, and never cuts an emoji in half", () => {
  expect(flowLabelOf({ key: "FERN", number: 16, title: "Bed and PC" })).toBe("FERN-16 Bed and PC");
  expect(flowLabelOf({ key: "A", number: 1, title: "x".repeat(300) })).toHaveLength(120);
  const cut = flowLabelOf({ key: "A", number: 1, title: "x".repeat(115) + "\u{1F6CF}" });
  expect(cut).toBe("A-1 " + "x".repeat(115));
});
