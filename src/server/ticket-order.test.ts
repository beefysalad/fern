import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";
import type { Place, TicketStatus } from "@/lib/fern/tickets";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject } from "./projects";
import { createTicket, listTickets, moveTicket, TicketNotFoundError } from "./tickets";

beforeEach(resetDb);

let userId: string;
const ids: Record<string, string> = {};

async function setup(titles: string[] = [], status: TicketStatus = "BACKLOG") {
  userId = (await makeUser()).id;
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  // Created in reverse, so the column reads in the order given.
  for (const title of [...titles].reverse()) ids[title] = (await createTicket(userId, "FERN", { title, status })).id;
}
const numberOf = async (title: string) => (await testDb.ticket.findFirstOrThrow({ where: { userId, title } })).number;
const move = async (title: string, status: TicketStatus, place?: Place) =>
  moveTicket(userId, await exactTicket(await numberOf(title)), { status, place });
const column = async (status: TicketStatus = "BACKLOG") =>
  (await listTickets(userId, "FERN")).filter((c) => c.status === status).map((c) => c.title).join(" ");
const rows = () => testDb.ticket.findMany({ where: { userId }, orderBy: { number: "asc" } });
const lines = async (title: string) =>
  (await testDb.ticketActivity.findMany({ where: { ticket: { userId, title } }, orderBy: { createdAt: "asc" } })).map((a) => a.text);

describe("order", () => {
  it("puts a new ticket on top of its column, 1024 above the last", async () => {
    await setup(["a", "b", "c"]);
    expect(await column()).toBe("a b c");
    const positions = (await testDb.ticket.findMany({ orderBy: { position: "asc" } })).map((t) => t.position);
    expect(positions).toEqual([positions[0], positions[0] + 1024, positions[0] + 2048]);
  });

  it("moves before, after and to the top", async () => {
    await setup(["a", "b", "c", "d"]);
    await move("d", "BACKLOG", { before: ids.b });
    expect(await column()).toBe("a d b c");
    await move("a", "BACKLOG", { after: ids.b });
    expect(await column()).toBe("d b a c");
    await move("c", "BACKLOG", { after: ids.c });
    await move("c", "BACKLOG", "top");
    expect(await column()).toBe("c d b a");
    await move("d", "BACKLOG", { after: ids.a });
    expect(await column()).toBe("c b a d");
  });

  it("moves across columns, to a place or to the top", async () => {
    await setup(["a", "b", "c"]);
    await move("a", "NEXT");
    await move("b", "NEXT", { after: ids.a });
    expect([await column(), await column("NEXT")]).toEqual(["c", "a b"]);
    await move("c", "NEXT");
    expect(await column("NEXT")).toBe("c a b");
  });

  it("changes nothing when a card is moved to where it already is", async () => {
    await setup(["a", "b", "c"]);
    const before = await rows();
    const same: Place[] = [{ before: ids.b }, { after: ids.b }, { after: ids.a }, { before: ids.c }];
    for (const place of same) await move("b", "BACKLOG", place);
    await move("b", "BACKLOG");
    await move("a", "BACKLOG", "top");
    expect(await rows()).toEqual(before);
  });

  it("renumbers the column when a gap runs out, keeping the order", async () => {
    await setup(["a", "b", "c", "d"]);
    const stamps = async () => (await rows()).filter((t) => t.title === "a" || t.title === "d").map((t) => t.updatedAt);
    const untouched = await stamps();
    for (let i = 0; i < 12; i++) await move(i % 2 ? "b" : "c", "BACKLOG", { after: ids.a });
    expect(await column()).toBe("a b c d");
    const positions = (await rows()).map((t) => t.position);
    expect(new Set(positions).size).toBe(4);
    // Renumbering is not an edit, so it must not change which ticket counts as last updated.
    expect(await stamps()).toEqual(untouched);
  });

  it("renumbers instead of leaving the range of a position", async () => {
    await setup(["a", "b"]);
    await testDb.ticket.update({ where: { id: ids.a }, data: { position: -2147483648 } });
    await createTicket(userId, "FERN", { title: "top" });
    expect(await column()).toBe("top a b");
    await testDb.ticket.update({ where: { id: ids.b }, data: { position: 2147483647 } });
    await move("top", "BACKLOG", { after: ids.b });
    expect(await column()).toBe("a b top");
  });

  it("goes to the top when the neighbour is deleted, in another column or not theirs", async () => {
    await setup(["a", "b", "c", "d"]);
    await move("d", "NEXT");
    await testDb.ticket.update({ where: { id: ids.b }, data: { deletedAt: new Date() } });
    const owner = userId;
    await setup(["x"]);
    const foreign = ids.x;
    userId = owner;
    for (const neighbour of [ids.b, ids.d, foreign, "missing"]) {
      await move("a", "BACKLOG", { after: ids.c });
      await move("a", "BACKLOG", { after: neighbour });
      expect(await column()).toBe("a c");
    }
  });

  it("treats a deleted ticket as missing and ignores it in positions", async () => {
    await setup(["a", "b"]);
    await testDb.ticket.update({ where: { id: ids.a }, data: { deletedAt: new Date(), position: -500000 } });
    await expect(move("a", "NEXT")).rejects.toThrow(TicketNotFoundError);
    await createTicket(userId, "FERN", { title: "c" });
    const at = async (title: string) => (await rows()).find((t) => t.title === title)!.position;
    expect(await at("c")).toBe((await at("b")) - 1024);
  });

  it("keeps every ticket once, at its own position, under parallel moves", async () => {
    const titles = ["a", "b", "c", "d", "e", "f", "g", "h"];
    await setup(titles);
    await Promise.all(titles.map((title, i) => move(title, "BACKLOG", i % 2 ? "top" : { after: ids.d })));
    expect((await column()).split(" ").sort()).toEqual(titles);
    expect(new Set((await rows()).map((t) => t.position)).size).toBe(8);
  });

  it("refuses a status that does not exist in one plain sentence", async () => {
    await setup(["a"]);
    await expect(move("a", "LATER" as TicketStatus)).rejects.toThrow(/Status must be Backlog, Next, Doing or Done/);
  });
});

describe("done", () => {
  it("keeps doneAt and Today in step and logs each real change once", async () => {
    await setup(["a", "b"]);
    await testDb.ticket.update({ where: { id: ids.a }, data: { showOnToday: true } });
    const doing = await move("a", "DOING");
    expect(doing).toMatchObject({ status: "DOING", showOnToday: true, doneAt: null });
    await move("a", "DOING");
    const done = await move("a", "DONE");
    expect(done).toMatchObject({ status: "DONE", showOnToday: false, doneAt: expect.any(String) });
    expect(done).not.toHaveProperty("description");
    await move("b", "DONE");
    expect((await move("a", "DONE", { before: ids.b })).doneAt).toBe(done.doneAt);
    expect((await move("a", "NEXT")).doneAt).toBeNull();
    expect(await lines("a")).toEqual(["Created", "Moved to Doing", "Moved to Done", "Moved to Next"]);
  });

  describe("with a finish time", () => {
    const moveTo = async (to: object, user = userId) => moveTicket(user, await exactTicket(1), to as { status: TicketStatus });
    const earlier = "2026-12-01T08:30:00.000Z";

    it("puts back the one the ticket had before it left Done", async () => {
      await setup(["a"]);
      await testDb.ticket.update({ where: { id: ids.a }, data: { status: "DONE", doneAt: new Date(earlier) } });
      await moveTo({ status: "NEXT" });
      expect(await moveTo({ status: "DONE", doneAt: earlier })).toMatchObject({ status: "DONE", doneAt: earlier });
      // Also when the ticket is in Done again already.
      await moveTo({ status: "NEXT" });
      await moveTo({ status: "DONE" });
      expect((await moveTo({ status: "DONE", doneAt: earlier })).doneAt).toBe(earlier);
    });

    it("refuses one for another status, in the future or that is not a time", async () => {
      await setup(["a"]);
      const before = await rows();
      const at = (ms: number) => new Date(Date.now() + ms).toISOString();
      for (const [to, message] of [
        [{ status: "NEXT", doneAt: earlier }, "Only a ticket moved to Done has a finish time"],
        [{ status: "DONE", doneAt: at(5 * 60_000) }, "A finish time cannot be in the future"],
        [{ status: "DONE", doneAt: "yesterday" }, "That is not a finish time"],
        [{ status: "DONE", doneAt: 5 }, "That is not a finish time"],
      ] as const) await expect(moveTo(to)).rejects.toMatchObject({ issues: [{ message }] });
      expect(await rows()).toEqual(before);
      // A clock slightly ahead is fine.
      const soon = at(30_000);
      expect((await moveTo({ status: "DONE", doneAt: soon })).doneAt).toBe(soon);
    });

    it("still finds nothing for another person", async () => {
      await setup(["a"]);
      const other = (await makeUser()).id;
      await expect(moveTo({ status: "DONE", doneAt: earlier }, other)).rejects.toThrow(TicketNotFoundError);
    });
  });

  it("logs an assistant's move under its name", async () => {
    await setup(["a"]);
    await moveTicket(userId, await exactTicket(1), { status: "DOING" }, { kind: "ASSISTANT", name: "Codex" });
    expect(await testDb.ticketActivity.findFirstOrThrow({ where: { text: "Moved to Doing" } })).toMatchObject({ actor: "ASSISTANT", actorName: "Codex" });
  });
});
