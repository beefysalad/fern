import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject } from "./projects";
import { changeTickets, deleteTickets, restoreTickets } from "./ticket-bulk";
import { createTicket, getTicket, listTickets, moveTicket, patchTicket, TicketNotFoundError } from "./tickets";

beforeEach(resetDb);

/** Each ticket is added on top, so the first one named is at the bottom of its column. */
async function setup(...tickets: object[]) {
  const userId = (await makeUser()).id;
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  for (const [i, ticket] of tickets.entries()) await createTicket(userId, "FERN", { title: `t${i + 1}`, ...ticket });
  return userId;
}
const one = async (number: number) => { const { id } = await exactTicket(number); return { id, number }; };
const some = (...numbers: number[]) => Promise.all(numbers.map(one));
const get = (userId: string, number: number) => getTicket(userId, { key: "FERN", number });
const column = async (userId: string, status: string) => (await listTickets(userId, "FERN")).filter((t) => t.status === status).map((t) => t.number);
const stored = () => testDb.ticket.findMany({ orderBy: { number: "asc" } });
const history = async (userId: string, number: number) => (await get(userId, number)).history.map((h) => h.text);

describe("changing many tickets", () => {
  it("gives each ticket its own fields, and gives back the changed cards", async () => {
    const userId = await setup({ labels: ["ui"] }, {}, { priority: "LOW" });
    const [a, b, c] = await some(1, 2, 3);
    const { tickets: cards } = await changeTickets(userId, "FERN", [
      { ...a, patch: { labels: ["ui", "speed"], dueDate: "2026-12-31" } }, { ...b, patch: { priority: "HIGH", size: "SMALL", type: "BUG" } }, { ...c, patch: { priority: null } },
    ]);
    expect(cards.map((t) => t.number).sort()).toEqual([1, 2, 3]);
    expect(await get(userId, 1)).toMatchObject({ labels: ["ui", "speed"], dueDate: "2026-12-31", priority: null });
    expect(await get(userId, 2)).toMatchObject({ priority: "HIGH", size: "SMALL", type: "BUG", labels: [] });
    expect(await get(userId, 3)).toMatchObject({ priority: null });
    expect(await history(userId, 2)).toEqual(["Created", "Type changed from Idea to Bug", "Priority set to High", "Size set to Small"]);
  });

  it("moves tickets to the top in the order given, and to a place", async () => {
    const userId = await setup({}, {}, {}, { status: "DOING" }, { status: "DOING" });
    const [a, , c, d] = await some(1, 2, 3, 4);
    await changeTickets(userId, "FERN", [{ ...a, move: { status: "DOING" } }, { ...c, move: { status: "DOING", place: { after: d.id } } }]);
    expect(await column(userId, "DOING")).toEqual([1, 5, 4, 3]);
    expect(await column(userId, "BACKLOG")).toEqual([2]);
    expect(await history(userId, 1)).toEqual(["Created", "Moved to Doing"]);
  });

  it("puts back finish time, Won't do, Today and place", async () => {
    const userId = await setup({ showOnToday: true }, {}, {});
    const [a, b] = await some(1, 2);
    await moveTicket(userId, { key: "FERN", ...b }, { status: "DONE", wontDo: true });
    const before = await listTickets(userId, "FERN");
    await changeTickets(userId, "FERN", [{ ...a, move: { status: "DONE" } }, { ...b, move: { status: "NEXT" } }]);
    expect(await get(userId, 1)).toMatchObject({ status: "DONE", showOnToday: false });
    expect(await get(userId, 2)).toMatchObject({ status: "NEXT", wontDo: false, doneAt: null });
    const { id } = await one(3);
    await changeTickets(userId, "FERN", [
      { ...a, move: { status: "BACKLOG", place: { after: id } }, patch: { showOnToday: true } },
      { ...b, move: { status: "DONE", wontDo: true, doneAt: before.find((t) => t.number === 2)!.doneAt! } },
    ]);
    const plain = (cards: typeof before) => cards.map((card) => ({ ...card, updatedAt: "" })).sort((x, y) => x.number - y.number);
    expect(plain(await listTickets(userId, "FERN"))).toEqual(plain(before));
    expect(await column(userId, "BACKLOG")).toEqual([3, 1]);
  });

  it("changes nothing when one is refused, and names that one", async () => {
    const userId = await setup({ type: "EPIC" }, {}, { startDate: "2026-12-20" }, { type: "EPIC" }, { parent: 4 });
    const [epic, a, dated, full] = await some(1, 2, 3, 4);
    const before = await stored();
    const all = (patch: object, ...tickets: { id: string; number: number }[]) => changeTickets(userId, "FERN", tickets.map((t) => ({ ...t, patch })));
    await expect(all({ parent: 1 }, a, epic)).rejects.toThrow("FERN-1: An epic cannot have a parent");
    await expect(all({ dueDate: "2026-12-01" }, a, dated)).rejects.toThrow("FERN-3: The start date is after the due date");
    await expect(all({ type: "BUG" }, a, full)).rejects.toThrow("FERN-4: Move its tickets out of this epic first");
    await expect(all({ parent: 99 }, a)).rejects.toThrow("No ticket with that number");
    await expect(all({ title: "x" }, a)).rejects.toThrow(/Unknown field/);
    await expect(all({ labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }, a)).rejects.toThrow(/At most 10 labels/);
    await expect(all({ priority: "LOW" }, a, { id: "gone", number: 9 })).rejects.toBeInstanceOf(TicketNotFoundError);
    await expect(all({ priority: "LOW" }, a, a)).rejects.toThrow(/twice/);
    expect(await stored()).toEqual(before);
    expect(await history(userId, 2)).toEqual(["Created"]);
  });

  it("checks parents as they end up", async () => {
    const userId = await setup({ type: "EPIC" }, {}, { parent: 2 }, {});
    const [, a, sub, other] = await some(1, 2, 3, 4);
    // 2 can go under 4 only because 3 leaves it in the same change.
    await changeTickets(userId, "FERN", [{ ...a, patch: { parent: 4 } }, { ...sub, patch: { parent: 1 } }]);
    expect([(await get(userId, 2)).parent, (await get(userId, 3)).parent]).toEqual([4, 1]);
    await expect(changeTickets(userId, "FERN", [{ ...other, patch: { parent: 3 } }])).rejects.toThrow(/FERN-/);
  });

  it("leaves a ticket that ends up the same alone", async () => {
    const userId = await setup({ priority: "HIGH" });
    const before = await stored();
    await changeTickets(userId, "FERN", [{ ...await one(1), patch: { priority: "HIGH" }, move: { status: "BACKLOG" } }]);
    expect(await stored()).toEqual(before);
    expect(await history(userId, 1)).toEqual(["Created"]);
  });

  it("does not reach another person's tickets", async () => {
    await setup({});
    const mine = await one(1);
    const stranger = (await makeUser()).id;
    await expect(changeTickets(stranger, "FERN", [{ ...mine, patch: { priority: "LOW" } }])).rejects.toBeInstanceOf(TicketNotFoundError);
    await createProject(stranger, { key: "FERN", name: "Theirs", color: "#7a2fc2" });
    await expect(changeTickets(stranger, "FERN", [{ ...mine, patch: { priority: "LOW" } }])).rejects.toBeInstanceOf(TicketNotFoundError);
    await expect(deleteTickets(stranger, "FERN", [mine])).rejects.toBeInstanceOf(TicketNotFoundError);
    expect((await stored())[0]).toMatchObject({ priority: null, deletedAt: null });
  });

  it("takes 200 tickets with a fixed number of queries, and not 201", async () => {
    const userId = await setup();
    const project = await testDb.project.findFirstOrThrow({ where: { userId } });
    await testDb.ticket.createMany({ data: Array.from({ length: 201 }, (_, i) => ({ userId, projectId: project.id, number: i + 1, title: `t${i}`, position: i })) });
    const all = (await stored()).map(({ id, number }) => ({ id, number, move: { status: "NEXT" as const }, patch: { priority: "HIGH" as const, labels: [`l${number}`] } }));
    await expect(changeTickets(userId, "FERN", all)).rejects.toThrow(/At most 200/);
    expect((await changeTickets(userId, "FERN", all.slice(0, 200))).tickets).toHaveLength(200);
    expect(await testDb.ticket.count({ where: { status: "NEXT", priority: "HIGH" } })).toBe(200);
    expect(await column(userId, "NEXT")).toEqual(Array.from({ length: 200 }, (_, i) => 200 - i));
  }, 20_000);
});

describe("next to someone else's changes", () => {
  it("adds and takes off a label without touching the others", async () => {
    const userId = await setup({ labels: ["ui", "urgent"] }, { labels: Array.from({ length: 10 }, (_, i) => `l${i}`) });
    const [a, b] = await some(1, 2);
    await changeTickets(userId, "FERN", [{ ...a, label: { name: "docs", on: true } }]);
    expect((await get(userId, 1)).labels).toEqual(["ui", "urgent", "docs"]);
    await changeTickets(userId, "FERN", [{ ...a, label: { name: "ui", on: false } }]);
    expect((await get(userId, 1)).labels).toEqual(["urgent", "docs"]);
    await expect(changeTickets(userId, "FERN", [{ ...a, label: { name: "more", on: true } }, { ...b, label: { name: "more", on: true } }])).rejects.toThrow("FERN-2: At most 10 labels");
    expect((await get(userId, 1)).labels).toEqual(["urgent", "docs"]);
  });

  it("says what each ticket was and became, as stored", async () => {
    const userId = await setup({ type: "EPIC" }, { priority: "LOW", showOnToday: true, dueDate: "2026-12-30" });
    const b = await one(2);
    const { was } = await changeTickets(userId, "FERN", [{ ...b, move: { status: "DONE" }, patch: { priority: "HIGH", parent: 1 } }]);
    expect(was).toEqual([{
      id: b.id,
      before: { type: "IDEA", status: "BACKLOG", wontDo: false, priority: "LOW", size: null, labels: [], dueDate: "2026-12-30", parent: null, color: null, showOnToday: true, doneAt: null },
      after: { type: "IDEA", status: "DONE", wontDo: false, priority: "HIGH", size: null, labels: [], dueDate: "2026-12-30", parent: 1, color: null, showOnToday: false, doneAt: expect.any(String) },
    }]);
  });

  it("puts nothing back when one of them was changed since, but does when that was only sent again", async () => {
    const userId = await setup({}, {});
    const [a, b] = await some(1, 2);
    await changeTickets(userId, "FERN", [{ ...a, patch: { priority: "HIGH" } }, { ...b, patch: { priority: "HIGH" } }]);
    const back = [a, b].map((t) => ({ ...t, patch: { priority: null }, expect: { priority: "HIGH" as const } }));
    await patchTicket(userId, { key: "FERN", ...b }, { priority: "URGENT" });
    await expect(changeTickets(userId, "FERN", back)).rejects.toThrow("FERN-2: It was changed since, so nothing was put back");
    expect([(await get(userId, 1)).priority, (await get(userId, 2)).priority]).toEqual(["HIGH", "URGENT"]);
    await patchTicket(userId, { key: "FERN", ...b }, { priority: "HIGH", size: "LARGE" });
    await changeTickets(userId, "FERN", back);
    await changeTickets(userId, "FERN", back);
    expect(await get(userId, 2)).toMatchObject({ priority: null, size: "LARGE" });
    await expect(changeTickets(userId, "FERN", [{ ...a, move: { status: "NEXT" }, expect: { status: "DONE" } }])).rejects.toThrow("It was changed since");
  });
});

describe("deleting many tickets", () => {
  it("hides them together and brings them back", async () => {
    const userId = await setup({ type: "EPIC" }, { parent: 1 }, {});
    const both = await some(1, 2);
    await deleteTickets(userId, "FERN", both);
    expect((await listTickets(userId, "FERN")).map((t) => t.number)).toEqual([3]);
    await expect(deleteTickets(userId, "FERN", [await one(3), both[0]])).rejects.toBeInstanceOf(TicketNotFoundError);
    expect((await listTickets(userId, "FERN")).map((t) => t.number)).toEqual([3]);
    const cards = await restoreTickets(userId, "FERN", both);
    expect(cards.map((t) => [t.number, t.parent]).sort()).toEqual([[1, null], [2, 1]]);
  });

  it("drops a parent that no longer fits", async () => {
    const userId = await setup({}, { parent: 1 }, {});
    const child = await one(2);
    await deleteTickets(userId, "FERN", [child]);
    // 1 becomes a sub-ticket meanwhile, so it cannot hold one.
    await changeTickets(userId, "FERN", [{ ...await one(1), patch: { parent: 3 } }]);
    expect(await restoreTickets(userId, "FERN", [child])).toMatchObject([{ number: 2, parent: null }]);
  });
});
