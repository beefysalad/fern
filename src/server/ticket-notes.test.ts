import { beforeEach, expect, it, vi } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject } from "./projects";
import { addTicketNote, deleteTicketNote, editTicketNote } from "./ticket-notes";
import { createTicket, findTickets, getTicket, listTickets, patchTicket } from "./tickets";

beforeEach(resetDb);
const OWNER = { kind: "OWNER" } as const;
const CLAUDE = { kind: "ASSISTANT", name: "Claude" } as const;

async function setup(...titles: string[]) {
  const userId = (await makeUser()).id;
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  for (const title of titles) await createTicket(userId, "FERN", { title });
  return userId;
}
const lines = async (userId: string) => (await getTicket(userId, { key: "FERN", number: 1 })).history.map((h) => h.text);

it("writes a line for each changed field, and none for a change that is nothing or is refused", async () => {
  const userId = await setup("a");
  const ref = await exactTicket(1);
  await patchTicket(userId, ref, { priority: "HIGH", dueDate: "2027-01-03" });
  await patchTicket(userId, ref, { priority: "HIGH" });
  await expect(patchTicket(userId, ref, { priority: "LOW", blockedBy: [9] })).rejects.toThrow();
  expect(await lines(userId)).toEqual(["Created", "Priority set to High", "Due date set to Jan 3, 2027"]);
});

it("does not name the linked Fern page, which an assistant may not be allowed to see", async () => {
  const userId = await setup("a");
  const page = await testDb.page.create({ data: { userId, title: "Secret plan" } });
  await patchTicket(userId, await exactTicket(1), { pageId: page.id });
  expect(await lines(userId)).toEqual(["Created"]);
});

it("finds a ticket by its issue number, first", async () => {
  const userId = await setup("a", "b", "mentions #185");
  await patchTicket(userId, await exactTicket(1), { issueUrl: "https://github.com/a/b/issues/185" });
  await patchTicket(userId, await exactTicket(2), { issueUrl: "https://github.com/a/b/issues/1850" });
  expect((await findTickets(userId, "#185")).map((t) => t.number)).toEqual([1, 3]);
});

it("lets the owner change and delete their own notes", async () => {
  const userId = await setup("a");
  const ref = await exactTicket(1);
  const long = "x".repeat(10_000);
  const { notes: [first] } = await addTicketNote(userId, ref, long, OWNER);
  await addTicketNote(userId, ref, "second", OWNER);
  expect(first).toMatchObject({ text: long, editedAt: null });
  const edited = await editTicketNote(userId, ref, first.id, { text: " shorter ", previous: long });
  expect(edited.notes.map((n) => [n.text, n.editedAt])).toEqual([["shorter", expect.any(String)], ["second", null]]);
  await expect(editTicketNote(userId, ref, first.id, { text: "late", previous: long })).rejects.toThrow(/^That note changed since you opened it$/);
  await expect(editTicketNote(userId, ref, first.id, { text: "x".repeat(10_001), previous: "shorter" })).rejects.toThrow(/at most 10000/);
  expect((await deleteTicketNote(userId, ref, first.id)).notes.map((n) => n.text)).toEqual(["second"]);
});

it("changes no assistant's note, history, other ticket's or other person's note", async () => {
  const userId = await setup("a", "b");
  const other = (await makeUser()).id;
  const [one, two] = [await exactTicket(1), await exactTicket(2)];
  const theirs = (await addTicketNote(userId, one, "by Claude", CLAUDE)).notes[0].id;
  const history = (await getTicket(userId, one)).history[0].id;
  const elsewhere = (await addTicketNote(userId, two, "on b", OWNER)).notes[0].id;
  const before = await testDb.ticketActivity.findMany({ orderBy: { id: "asc" } });
  for (const id of [theirs, history, elsewhere, "nope"]) {
    await expect(editTicketNote(userId, one, id, { text: "x", previous: "by Claude" })).rejects.toThrow(/^That note cannot be changed$/);
    await expect(deleteTicketNote(userId, one, id)).rejects.toThrow(/^That note cannot be changed$/);
  }
  await expect(deleteTicketNote(other, two, elsewhere)).rejects.toThrow(/Ticket not found/);
  expect(await testDb.ticketActivity.findMany({ orderBy: { id: "asc" } })).toEqual(before);
});

it("says when a ticket last changed, a note on it included", async () => {
  const userId = await setup("a");
  const ref = await exactTicket(1);
  await testDb.ticketActivity.updateMany({ data: { createdAt: new Date("2026-01-01T00:00:00Z") } });
  await testDb.$executeRaw`UPDATE "Ticket" SET "updatedAt" = '2026-02-01T00:00:00Z'`;
  expect((await getTicket(userId, ref)).updatedAt).toBe("2026-02-01T00:00:00.000Z");
  const { notes: [note] } = await addTicketNote(userId, ref, "x", OWNER);
  expect((await getTicket(userId, ref)).updatedAt).toBe(note.createdAt);
});

it("counts a ticket's notes on its card, not its history", async () => {
  const userId = await setup("a", "b");
  const ref = await exactTicket(1);
  await addTicketNote(userId, ref, "x", OWNER);
  await addTicketNote(userId, ref, "y", CLAUDE);
  expect((await listTickets(userId, "FERN")).map((t) => [t.number, t.noteCount]).sort()).toEqual([[1, 2], [2, 0]]);
});
