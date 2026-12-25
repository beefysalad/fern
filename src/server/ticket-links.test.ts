import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject } from "./projects";
import { createTicket, deleteTicket, getTicket, moveTicket, patchTicket, restoreTicket } from "./tickets";

beforeEach(resetDb);

let userId = "";
async function setup(count: number) {
  userId = (await makeUser()).id;
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  for (let i = 1; i <= count; i++) await createTicket(userId, "FERN", { title: `t${i}` });
}
const get = (number: number) => getTicket(userId, { key: "FERN", number });
const patch = async (number: number, fields: object) => patchTicket(userId, await exactTicket(number), fields);
const move = async (number: number, to: Parameters<typeof moveTicket>[2]) => moveTicket(userId, await exactTicket(number), to);
const remove = async (number: number) => deleteTicket(userId, await exactTicket(number));
const restore = async (number: number) => restoreTicket(userId, await exactTicket(number));
const stored = async () => [await testDb.ticket.findMany({ orderBy: { number: "asc" } }), await testDb.ticketLink.findMany({ orderBy: { id: "asc" } }), await testDb.ticketActivity.count()];

describe("epics and sub-tickets", () => {
  it("holds three levels and says why it refuses a fourth, changing nothing", async () => {
    await setup(5);
    expect(await patch(1, { type: "EPIC" })).toMatchObject({ type: "EPIC", color: "#7a2fc2" });
    expect(await patch(2, { parent: 1 })).toMatchObject({ parent: 1 });
    expect(await patch(3, { parent: 2 })).toMatchObject({ parent: 2 });
    expect((await get(2)).subTickets).toEqual([{ number: 3, title: "t3", status: "BACKLOG", wontDo: false }]);
    await patch(5, { type: "EPIC" });
    const before = await stored();
    for (const [number, fields, message] of [
      [5, { parent: 1 }, "An epic cannot have a parent"],
      [4, { parent: 4 }, "A ticket cannot be its own parent"],
      [4, { parent: 3 }, "A sub-ticket cannot have sub-tickets of its own"],
      [2, { parent: 4 }, "A ticket with sub-tickets can only go under an epic"],
      [2, { type: "EPIC" }, "Remove its parent first"],
      [1, { type: "BUG" }, "Move its tickets out of this epic first"],
      [4, { color: "#2383e2" }, "Only an epic has a color"],
      [4, { parent: 9 }, "No ticket with that number in this project"],
    ] as const) await expect(patch(number, fields)).rejects.toThrow(new RegExp(`^${message}$`));
    await expect(createTicket(userId, "FERN", { title: "x", parent: 3 })).rejects.toThrow(/^A sub-ticket cannot/);
    expect(await stored()).toEqual(before);
  });

  it("turns a ticket into an epic and back, with its color", async () => {
    await setup(1);
    await createTicket(userId, "FERN", { title: "epic", type: "EPIC", color: "#0f7b6c", showOnToday: true });
    expect(await get(2)).toMatchObject({ color: "#0f7b6c", showOnToday: false });
    await patch(1, { parent: 2, showOnToday: true });
    expect(await patch(1, { type: "EPIC", parent: null })).toMatchObject({ type: "EPIC", parent: null, showOnToday: false, color: expect.stringMatching(/^#/) });
    expect(await patch(1, { type: "CHORE" })).toMatchObject({ type: "CHORE", color: null });
  });

  it("brings a deleted parent's links back", async () => {
    await setup(2);
    await patch(2, { parent: 1 });
    await remove(1);
    expect(await get(2)).toMatchObject({ parent: null });
    await restore(1);
    expect(await get(2)).toMatchObject({ parent: 1 });
  });

  it("drops the links that no longer fit when a parent is restored", async () => {
    await setup(4);
    await patch(1, { type: "EPIC" });
    await patch(2, { parent: 1 });
    await patch(3, { parent: 2 });
    await remove(2);
    // Meanwhile the sub-ticket got one of its own, and the epic became something else.
    await patch(4, { parent: 3 });
    await patch(1, { type: "FEATURE" });
    await createTicket(userId, "FERN", { title: "epic", type: "EPIC" });
    await createTicket(userId, "FERN", { title: "holds the old epic" });
    await patch(1, { parent: 6 });
    await restore(2);
    expect((await get(2)).parent).toBeNull();
    expect((await get(3)).parent).toBeNull();
    expect((await get(4)).parent).toBe(3);
    // Free again: nothing hidden is left behind.
    expect(await patch(2, { parent: 5 })).toMatchObject({ parent: 5 });
  });
});

describe("blockers and related tickets", () => {
  const loop = /^That would make the tickets block each other$/;

  it("waits on every open blocker, and on none that is done or will not be done", async () => {
    await setup(3);
    expect(await patch(1, { blockedBy: [3, 2] })).toMatchObject({ blockedBy: [2, 3], waitsOn: [2, 3] });
    await move(2, { status: "DONE" });
    expect(await get(1)).toMatchObject({ blockedBy: [2, 3], waitsOn: [3] });
    await move(3, { status: "DONE", wontDo: true });
    expect(await get(1)).toMatchObject({ waitsOn: [] });
    expect(await get(3)).toMatchObject({ blocks: [1] });
  });

  it("refuses a loop along any path", async () => {
    await setup(4);
    await patch(1, { blockedBy: [2, 4] });
    await patch(2, { blockedBy: [3] });
    await expect(patch(3, { blockedBy: [1] })).rejects.toThrow(loop);
    await expect(patch(4, { blockedBy: [3, 1] })).rejects.toThrow(loop);
    expect(await patch(4, { blockedBy: [3] })).toMatchObject({ blockedBy: [3] });
  });

  it("reads a relation from both sides, and removes it from either", async () => {
    await setup(3);
    await patch(2, { relatesTo: [1, 3] });
    expect((await get(1)).relatesTo).toEqual([2]);
    expect(await patch(1, { relatesTo: [2, 3] })).toMatchObject({ relatesTo: [2, 3] });
    await patch(3, { relatesTo: [] });
    expect([(await get(1)).relatesTo, (await get(2)).relatesTo]).toEqual([[2], [1]]);
    await expect(patch(1, { relatesTo: [1] })).rejects.toThrow(/^A ticket cannot be related to itself$/);
  });

  it("keeps links to deleted tickets, so that restoring one brings them back", async () => {
    await setup(4);
    await patch(1, { blockedBy: [2], relatesTo: [3] });
    await remove(2);
    await remove(3);
    expect(await patch(1, { blockedBy: [4], relatesTo: [] })).toMatchObject({ blockedBy: [4], relatesTo: [] });
    await restore(2);
    await restore(3);
    expect(await get(1)).toMatchObject({ blockedBy: [2, 4], relatesTo: [3] });
  });

  it("stops at 20 links, on either end", async () => {
    await setup(22);
    const numbers = Array.from({ length: 19 }, (_, i) => i + 2);
    await patch(1, { relatesTo: numbers, blockedBy: [21] });
    await expect(patch(1, { relatesTo: [...numbers, 22] })).rejects.toThrow(/^A ticket can have at most 20 links$/);
    await expect(patch(22, { blockedBy: [1] })).rejects.toThrow(/^A ticket can have at most 20 links$/);
    expect((await get(22)).blockedBy).toEqual([]);
    // Taking some away is always allowed.
    expect((await patch(1, { relatesTo: [2] })).relatesTo).toEqual([2]);
  });

  it("refuses dates out of order, also against the stored one", async () => {
    await setup(1);
    await patch(1, { dueDate: "2026-12-10" });
    await expect(patch(1, { startDate: "2026-12-11" })).rejects.toThrow(/^The start date is after the due date$/);
    expect(await patch(1, { startDate: "2026-12-11", dueDate: null })).toMatchObject({ startDate: "2026-12-11", dueDate: null });
  });
});

describe("Won't do", () => {
  const history = async (number: number) => (await get(number)).history.map((h) => h.text);

  it("closes a ticket, takes it off Today and says so", async () => {
    await setup(1);
    await patch(1, { showOnToday: true });
    expect(await move(1, { status: "DONE", wontDo: true })).toMatchObject({ status: "DONE", wontDo: true, showOnToday: false, doneAt: expect.any(String) });
    expect(await history(1)).toEqual(["Created", "Closed as Won't do"]);
    await expect(move(1, { status: "NEXT", wontDo: true })).rejects.toThrow(/Only a ticket in Done can be Won't do/);
  });

  it("switches with Done and keeps the finish time, and reopening clears both", async () => {
    await setup(2);
    const { doneAt } = await move(1, { status: "DONE" });
    expect(await move(1, { status: "DONE", wontDo: true })).toMatchObject({ wontDo: true, doneAt });
    // Moved within Done, as a drag would.
    await move(2, { status: "DONE" });
    expect(await move(1, { status: "DONE", place: { after: (await exactTicket(2)).id } })).toMatchObject({ wontDo: true });
    expect(await move(1, { status: "DONE", wontDo: false })).toMatchObject({ wontDo: false, doneAt });
    await move(1, { status: "DONE", wontDo: true });
    expect(await move(1, { status: "NEXT" })).toMatchObject({ wontDo: false, doneAt: null });
    expect(await move(1, { status: "DONE", doneAt: doneAt!, wontDo: true })).toMatchObject({ wontDo: true, doneAt });
    expect(await history(1)).toEqual([
      "Created", "Moved to Done", "Closed as Won't do", "Moved to Done", "Closed as Won't do", "Moved to Next", "Closed as Won't do",
    ]);
  });
});
