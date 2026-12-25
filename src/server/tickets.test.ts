import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { exactProject, exactTicket, makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject, listProjects, updateProject } from "./projects";
import {
  completeTicket, createTicket, deleteTicket, findTickets, getTicket, listDoingTickets, listTickets, listTodayTickets, moveTicket,
  patchTicket, restoreTicket, saveDescription, saveShortText, setTicketStep, TicketNotFoundError, undoComplete, updateTicketAtOnce,
} from "./tickets";
import { addTicketNote } from "./ticket-notes";

beforeEach(resetDb);

const fern = { key: "FERN", name: "Fern", color: "#7a2fc2" };
const ref = (number: number, key = "FERN") => ({ key, number });
const DAY = 24 * 60 * 60 * 1000;

async function setup(...titles: string[]) {
  const userId = (await makeUser()).id;
  await createProject(userId, fern);
  for (const title of titles) await createTicket(userId, "FERN", { title });
  return userId;
}
const get = (userId: string, number = 1) => getTicket(userId, ref(number));
const rows = () => testDb.ticket.findMany({ orderBy: [{ projectId: "asc" }, { number: "asc" }] });

describe("patching a ticket", () => {
  it("changes only the fields it names, and null or empty clears one", async () => {
    const userId = await setup("a");
    const page = await testDb.page.create({ data: { userId, title: "Notes" } });
    const fields = {
      type: "BUG", priority: "HIGH", prUrl: "https://github.com/a/b/pull/7", branch: "fix/undo", dueDate: "2026-12-31", size: "SMALL",
      labels: ["ui"], shipsIn: "1.2.0", environment: "Safari", pageId: page.id, linkUrl: "https://example.com", showOnToday: true,
    };
    expect(await patchTicket(userId, await exactTicket(1), fields)).toMatchObject({ ...fields, title: "a", revision: 1, status: "BACKLOG" });
    expect(await patchTicket(userId, await exactTicket(1), { priority: null })).toMatchObject({ ...fields, priority: null });
    const cleared = {
      priority: null, prUrl: null, branch: "", dueDate: null, size: null, labels: [], shipsIn: null, environment: "", pageId: null, linkUrl: "",
    };
    expect(await patchTicket(userId, await exactTicket(1), cleared)).toMatchObject({
      ...cleared, branch: null, environment: null, linkUrl: null, page: null, type: "BUG", showOnToday: true,
    });
  });

  it("refuses values over each limit and fields it may not change", async () => {
    const userId = await setup("a");
    const before = await rows();
    const bad: [object, RegExp][] = [
      [{ branch: "x".repeat(201) }, /at most 200/],
      [{ labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }, /At most 10 labels/],
      [{ labels: ["x".repeat(31)] }, /at most 30/],
      [{ shipsIn: "x".repeat(41) }, /at most 40/],
      [{ environment: "x".repeat(121) }, /at most 120/],
      [{ branch: "a\u0000" }, /NUL/],
      [{ title: "new" }, /Unknown field: title/],
      [{ description: "new" }, /Unknown field: description/],
      [{ leftOff: "new" }, /Unknown field: leftOff/],
      [{ status: "DONE" }, /Unknown field: status/],
    ];
    for (const [patch, message] of bad) await expect(patchTicket(userId, await exactTicket(1), patch)).rejects.toThrow(message);
    expect(await rows()).toEqual(before);
  });

  it("keeps a finished ticket off Today", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "done", status: "DONE" });
    expect(await patchTicket(userId, await exactTicket(1), { showOnToday: true })).toMatchObject({ showOnToday: false });
  });

  it("only takes the person's own page and a live blocker of the project", async () => {
    const userId = await setup("a", "b");
    const theirs = await testDb.page.create({ data: { userId: (await makeUser()).id } });
    await expect(patchTicket(userId, await exactTicket(1), { pageId: theirs.id })).rejects.toThrow(/^Page not found$/);
    await deleteTicket(userId, await exactTicket(2));
    for (const blockedBy of [[2], [9]]) {
      await expect(patchTicket(userId, await exactTicket(1), { blockedBy })).rejects.toThrow(/^No ticket with that number in this project$/);
    }
  });

  it("refuses a ticket that would block itself, directly or through others", async () => {
    const userId = await setup("a", "b", "c");
    const loop = /^That would make the tickets block each other$/;
    await expect(patchTicket(userId, await exactTicket(1), { blockedBy: [1] })).rejects.toThrow(loop);
    await patchTicket(userId, await exactTicket(1), { blockedBy: [2] });
    await expect(patchTicket(userId, await exactTicket(2), { blockedBy: [1] })).rejects.toThrow(loop);
    await patchTicket(userId, await exactTicket(2), { blockedBy: [3] });
    await expect(patchTicket(userId, await exactTicket(3), { blockedBy: [1] })).rejects.toThrow(loop);
    expect(await get(userId, 3)).toMatchObject({ blockedBy: [] });
    expect(await get(userId, 1)).toMatchObject({ blockedBy: [2] });
  });

  it("walks through deleted tickets when looking for a loop", async () => {
    const userId = await setup("a", "b", "c");
    await patchTicket(userId, await exactTicket(1), { blockedBy: [2] });
    await patchTicket(userId, await exactTicket(2), { blockedBy: [3] });
    await deleteTicket(userId, await exactTicket(2));
    await expect(patchTicket(userId, await exactTicket(3), { blockedBy: [1] })).rejects.toThrow(/block each other/);
  });

  it("finishes when the data already holds a loop", async () => {
    const userId = await setup("a", "b", "c");
    const [a, b] = await rows();
    await testDb.ticketLink.createMany({ data: [{ fromId: a.id, toId: b.id, kind: "BLOCKS" }, { fromId: b.id, toId: a.id, kind: "BLOCKS" }] });
    expect(await patchTicket(userId, await exactTicket(3), { blockedBy: [1] })).toMatchObject({ blockedBy: [1] });
  });

  it("waits on nothing once the blocker is deleted", async () => {
    const userId = await setup("blocker", "blocked");
    await patchTicket(userId, await exactTicket(2), { blockedBy: [1] });
    expect(await get(userId, 2)).toMatchObject({ waitsOn: [1] });
    await deleteTicket(userId, await exactTicket(1));
    expect(await get(userId, 2)).toMatchObject({ blockedBy: [], waitsOn: [] });
  });

  it("still reads a ticket whose page was trashed or deleted for good", async () => {
    const userId = await setup("a");
    const page = await testDb.page.create({ data: { userId, title: "Notes" } });
    await patchTicket(userId, await exactTicket(1), { pageId: page.id });
    await testDb.page.update({ where: { id: page.id }, data: { deletedAt: new Date(), trashRootId: page.id } });
    expect((await get(userId)).page).toEqual({ id: page.id, title: "Notes", trashed: true });
    await testDb.page.delete({ where: { id: page.id } });
    expect(await get(userId)).toMatchObject({ page: null, pageId: null });
  });
});

describe("saving the description", () => {
  const save = async (userId: string, text: string, baseRevision: number) => saveDescription(userId, await exactTicket(1), { text, baseRevision });

  it("stores the text exactly and raises the revision only when it changes", async () => {
    const userId = await setup("a");
    const text = "  indented\n\n- [ ] one  \n\n";
    expect(await save(userId, text, 1)).toMatchObject({ ok: true, ticket: { description: text, revision: 2 } });
    // The same text again, as a retry would send it.
    expect(await save(userId, text, 1)).toMatchObject({ ok: true, ticket: { revision: 2 } });
    expect(await save(userId, text, 2)).toMatchObject({ ok: true, ticket: { revision: 2 } });
  });

  it("gives back the newer ticket for a stale revision and changes nothing", async () => {
    const userId = await setup("a");
    await save(userId, "theirs", 1);
    const before = await rows();
    expect(await save(userId, "mine", 1)).toMatchObject({ ok: false, latest: { description: "theirs", revision: 2 } });
    expect(await rows()).toEqual(before);
  });

  it("lets exactly one of two saves at once win", async () => {
    const userId = await setup("a");
    const replies = await Promise.all([save(userId, "one", 1), save(userId, "two", 1)]);
    const won = replies.flatMap((r) => (r.ok ? [r.ticket.description] : []));
    const lost = replies.flatMap((r) => (r.ok ? [] : [r.latest.description]));
    expect(won).toHaveLength(1);
    expect(lost).toEqual(won);
    expect(await get(userId)).toMatchObject({ description: won[0], revision: 2 });
  });

  it("refuses text over the limit or holding NUL, rather than cutting it", async () => {
    const userId = await setup("a");
    await expect(save(userId, "x".repeat(20001), 1)).rejects.toThrow(/at most 20000/);
    await expect(save(userId, "a\u0000", 1)).rejects.toThrow(/NUL/);
    expect(await get(userId)).toMatchObject({ description: "", revision: 1 });
    expect(await save(userId, "x".repeat(20000), 1)).toMatchObject({ ok: true });
  });
});

describe("saving the title and left off", () => {
  const save = async (userId: string, field: "title" | "leftOff", text: string, previous: string) =>
    saveShortText(userId, await exactTicket(1), { field, text, previous });

  it("trims, leaves the revision alone and accepts a retry", async () => {
    const userId = await setup("a");
    expect(await save(userId, "title", " b ", "a")).toMatchObject({ ok: true, ticket: { title: "b", revision: 1 } });
    expect(await save(userId, "title", "b ", "a")).toMatchObject({ ok: true, ticket: { title: "b" } });
    expect(await save(userId, "leftOff", " halfway ", "")).toMatchObject({ ok: true, ticket: { leftOff: "halfway", revision: 1 } });
    expect(await save(userId, "leftOff", "  ", "halfway")).toMatchObject({ ok: true, ticket: { leftOff: "", title: "b" } });
  });

  it("refuses a stale previous value and changes nothing", async () => {
    const userId = await setup("a");
    await save(userId, "title", "theirs", "a");
    await save(userId, "leftOff", "there", "");
    const before = await rows();
    expect(await save(userId, "title", "mine", "a")).toMatchObject({ ok: false, latest: { title: "theirs" } });
    expect(await save(userId, "leftOff", "here", "")).toMatchObject({ ok: false, latest: { leftOff: "there" } });
    expect(await rows()).toEqual(before);
  });

  it("refuses an empty title and text over a limit", async () => {
    const userId = await setup("a");
    for (const title of ["", "   "]) await expect(save(userId, "title", title, "a")).rejects.toThrow(/^Invalid title$/);
    await expect(save(userId, "title", "x".repeat(201), "a")).rejects.toThrow(/at most 200/);
    await expect(save(userId, "leftOff", "x".repeat(501), "")).rejects.toThrow(/at most 500/);
    for (const field of ["title", "leftOff"] as const) await expect(save(userId, field, "a\u0000", "a")).rejects.toThrow(/NUL/);
    await expect(save(userId, "description" as "title", "x", "")).rejects.toThrow();
    expect(await get(userId)).toMatchObject({ title: "a", leftOff: "", description: "" });
    expect(await save(userId, "title", "x".repeat(200), "a")).toMatchObject({ ok: true });
    expect(await save(userId, "leftOff", "x".repeat(500), "")).toMatchObject({ ok: true });
  });

  it("refuses something that is not a save as invalid", async () => {
    const userId = await setup("a");
    for (const bad of [null, undefined, "title", 1]) await expect(saveShortText(userId, await exactTicket(1), bad as never)).rejects.toThrow(ZodError);
  });
});

describe("steps and notes", () => {
  const description = "- [ ] one\n- [ ] twin\n- [ ] twin\n";

  it("ticks one step by its text and raises the revision, once", async () => {
    const userId = await setup("a");
    await saveDescription(userId, await exactTicket(1), { text: description, baseRevision: 1 });
    const ticked = await setTicketStep(userId, await exactTicket(1), "one", true);
    expect(ticked).toMatchObject({ description: "- [x] one\n- [ ] twin\n- [ ] twin\n", revision: 3, steps: { done: 1, total: 3 } });
    const before = await rows();
    expect(await setTicketStep(userId, await exactTicket(1), "one", true)).toEqual(ticked);
    expect(await rows()).toEqual(before);
  });

  it("changes nothing when no step or several match", async () => {
    const userId = await setup("a");
    await saveDescription(userId, await exactTicket(1), { text: description, baseRevision: 1 });
    const before = await rows();
    await expect(setTicketStep(userId, await exactTicket(1), "missing", true)).rejects.toThrow(/^No step matches that text$/);
    await expect(setTicketStep(userId, await exactTicket(1), "twin", true)).rejects.toThrow(/^More than one step matches that text$/);
    expect(await rows()).toEqual(before);
  });

  it("adds a trimmed note under the name of who wrote it", async () => {
    const userId = await setup("a");
    const noted = await addTicketNote(userId, await exactTicket(1), "  Shipped it  ", { kind: "ASSISTANT", name: "Claude" });
    expect(noted.history.map((a) => a.text)).toEqual(["Created"]);
    expect(noted.notes).toEqual([{ id: expect.any(String), actor: "ASSISTANT", actorName: "Claude", text: "Shipped it", createdAt: expect.any(String), editedAt: null }]);
    for (const bad of ["  ", "x".repeat(10_001), "a\u0000"]) await expect(addTicketNote(userId, await exactTicket(1), bad, { kind: "OWNER" })).rejects.toThrow();
    expect((await addTicketNote(userId, await exactTicket(1), "x".repeat(10_000), { kind: "OWNER" })).notes).toHaveLength(2);
  });
});

describe("several changes at once", () => {
  const claude = { kind: "ASSISTANT", name: "Claude" } as const;
  const STALE = /^This ticket changed since you read it\. Read it again with get_ticket\.$/;
  const activity = async (userId: string) => (await get(userId)).history.map((a) => [a.actor, a.actorName, a.text]);

  it("applies them all, each on top of the one before, and logs the move under the assistant's name", async () => {
    const userId = await setup("a", "blocker");
    const all = {
      title: { text: " b ", previous: "a" },
      leftOff: { text: "halfway", previous: "" },
      description: { text: "- [ ] one", baseRevision: 1 },
      status: "DOING" as const,
      patch: { showOnToday: true, branch: "fix/undo", blockedBy: [2], labels: ["ui"] },
    };
    const after = {
      title: "b", leftOff: "halfway", description: "- [ ] one", revision: 2, status: "DOING", showOnToday: true, branch: "fix/undo",
      blockedBy: [2], labels: ["ui"], steps: { done: 0, total: 1 },
    };
    expect(await updateTicketAtOnce(userId, await exactTicket(1), all, claude)).toMatchObject(after);
    expect(await get(userId)).toMatchObject(after);
    expect(await activity(userId)).toEqual([["OWNER", null, "Created"], ["ASSISTANT", "Claude", "Moved to Doing"],
      ["ASSISTANT", "Claude", "Labels set to ui"], ["ASSISTANT", "Claude", "Branch set to fix/undo"], ["ASSISTANT", "Claude", "Blocked by FERN-2 added"]]);
    // The same call again, as a retry would send it.
    expect(await updateTicketAtOnce(userId, await exactTicket(1), all, claude)).toMatchObject(after);
    expect(await activity(userId)).toHaveLength(5);
  });

  it("follows the new status when it sets Show on Today", async () => {
    const userId = await setup("a");
    expect(await updateTicketAtOnce(userId, await exactTicket(1), { status: "DONE", patch: { showOnToday: true } }, claude))
      .toMatchObject({ status: "DONE", showOnToday: false, doneAt: expect.any(String) });
    expect(await updateTicketAtOnce(userId, await exactTicket(1), { status: "NEXT", patch: { showOnToday: true } }, claude))
      .toMatchObject({ status: "NEXT", showOnToday: true, doneAt: null });
  });

  it("puts a ticket that changes column on top, and leaves one that does not where it is", async () => {
    const userId = await setup("a", "b");
    await createTicket(userId, "FERN", { title: "c", status: "NEXT" });
    await updateTicketAtOnce(userId, await exactTicket(1), { status: "NEXT" }, claude);
    await updateTicketAtOnce(userId, await exactTicket(3), { status: "NEXT" }, claude);
    expect((await listTickets(userId, "FERN")).filter((t) => t.status === "NEXT").map((t) => t.title)).toEqual(["a", "c"]);
  });

  it("changes nothing when any one part is stale", async () => {
    const userId = await setup("a");
    await saveDescription(userId, await exactTicket(1), { text: "theirs", baseRevision: 1 });
    const before = await rows();
    const good = {
      title: { text: "b", previous: "a" }, leftOff: { text: "here", previous: "" }, description: { text: "mine", baseRevision: 2 },
      status: "DONE" as const, patch: { branch: "x" },
    };
    for (const stale of [
      { title: { text: "b", previous: "old" } },
      { leftOff: { text: "here", previous: "old" } },
      { description: { text: "mine", baseRevision: 1 } },
    ]) await expect(updateTicketAtOnce(userId, await exactTicket(1), { ...good, ...stale }, claude)).rejects.toThrow(STALE);
    expect(await rows()).toEqual(before);
    expect(await activity(userId)).toHaveLength(1);
  });

  it("changes nothing when any one part is refused, and says why", async () => {
    const userId = await setup("a");
    const before = await rows();
    const good = { title: { text: "b", previous: "a" }, description: { text: "mine", baseRevision: 1 }, status: "DONE" as const, patch: { branch: "x" } };
    const refused: [object, RegExp][] = [
      [{ patch: { blockedBy: [1] } }, /block each other/],
      [{ patch: { blockedBy: [9] } }, /^No ticket with that number in this project$/],
      [{ patch: { pageId: "nope" } }, /^Page not found$/],
      [{ patch: { branch: "x".repeat(201) } }, /at most 200/],
      [{ title: { text: " ", previous: "a" } }, /^Invalid title$/],
      [{ leftOff: { text: "x".repeat(501), previous: "" } }, /at most 500/],
      [{ status: "LATER" }, /Status must be/],
    ];
    for (const [part, message] of refused) await expect(updateTicketAtOnce(userId, await exactTicket(1), { ...good, ...part }, claude)).rejects.toThrow(message);
    expect(await rows()).toEqual(before);
    expect(await activity(userId)).toHaveLength(1);
  });
});

describe("deleting and restoring", () => {
  it("hides a deleted ticket from every read and count, and refuses changes to it", async () => {
    const userId = await setup("gone");
    await deleteTicket(userId, await exactTicket(1));
    await expect(get(userId)).rejects.toThrow(TicketNotFoundError);
    expect(await listTickets(userId, "FERN")).toEqual([]);
    expect(await findTickets(userId, "gone")).toEqual([]);
    expect((await listProjects(userId))[0]).toMatchObject({ open: 0, total: 0 });
    for (const change of [
      async () => deleteTicket(userId, await exactTicket(1)),
      async () => deleteTicket(userId, await exactTicket(9)),
      async () => patchTicket(userId, await exactTicket(1), { branch: "x" }),
      async () => saveDescription(userId, await exactTicket(1), { text: "x", baseRevision: 1 }),
      async () => saveShortText(userId, await exactTicket(1), { field: "title", text: "x", previous: "gone" }),
      async () => setTicketStep(userId, await exactTicket(1), "x", true),
      async () => addTicketNote(userId, await exactTicket(1), "x", { kind: "OWNER" }),
    ]) await expect(change()).rejects.toThrow(TicketNotFoundError);
  });

  it("restores a ticket as it was", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "doing", status: "DOING", showOnToday: true });
    await createTicket(userId, "FERN", { title: "done", status: "DONE" });
    for (const number of [1, 2]) {
      const [before, row] = [await get(userId, number), (await rows())[number - 1]];
      await deleteTicket(userId, await exactTicket(number));
      expect(await restoreTicket(userId, await exactTicket(number))).toEqual({ ...before, updatedAt: expect.any(String) });
      expect((await rows())[number - 1]).toMatchObject({ position: row.position, deletedAt: null });
      await expect(restoreTicket(userId, await exactTicket(number))).rejects.toThrow(TicketNotFoundError);
    }
  });

  it("removes for good the person's tickets deleted more than 30 days ago", async () => {
    const userId = await setup("29 days", "31 days", "trigger");
    await createProject(userId, { ...fern, key: "SIDE" });
    await createTicket(userId, "SIDE", { title: "31 days elsewhere" });
    const other = await setup("theirs");
    const now = new Date();
    const age = (title: string, days: number) => testDb.ticket.updateMany({ where: { title }, data: { deletedAt: new Date(now.getTime() - days * DAY) } });
    await age("29 days", 29);
    for (const title of ["31 days", "31 days elsewhere", "theirs"]) await age(title, 31);
    await deleteTicket(userId, await exactTicket(3), now);
    expect((await testDb.ticket.findMany({ orderBy: { title: "asc" } })).map((t) => t.title)).toEqual(["29 days", "theirs", "trigger"]);
    expect(await testDb.ticket.count({ where: { userId: other } })).toBe(1);
  });

  it("still deletes when the clean-up fails, says so in the log, and cleans up on the next delete", async () => {
    const userId = await setup("old", "first", "second");
    await testDb.ticket.updateMany({ where: { title: "old" }, data: { deletedAt: new Date(Date.now() - 31 * DAY) } });
    const cleanUp = vi.spyOn(testDb.ticket, "deleteMany").mockRejectedValueOnce(new Error("private detail"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await deleteTicket(userId, await exactTicket(2));
      expect(log.mock.calls).toEqual([["[tickets] clean-up failed", "Error"]]);
    } finally {
      cleanUp.mockRestore();
      log.mockRestore();
    }
    await expect(get(userId, 2)).rejects.toThrow(TicketNotFoundError);
    expect(await testDb.ticket.count({ where: { title: "old" } })).toBe(1);
    await deleteTicket(userId, await exactTicket(3));
    expect(await testDb.ticket.count({ where: { title: "old" } })).toBe(0);
  });
});

describe("finding tickets", () => {
  it("finds nothing for text the database cannot hold", async () => {
    const userId = await setup("a");
    expect(await findTickets(userId, "a\u0000")).toEqual([]);
    expect(await findTickets(userId, "a", "FERN\u0000")).toEqual([]);
  });

  const titles = async (userId: string, q: string, key?: string) => (await findTickets(userId, q, key)).map((t) => t.title);

  it("matches title, description, labels, branch and ref in any case, parked projects included", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "Undo gets stuck" });
    await createTicket(userId, "FERN", { title: "b", description: "the UNDO stack" });
    await createTicket(userId, "FERN", { title: "c", labels: ["ui", "Undoable"] });
    await createTicket(userId, "FERN", { title: "d", branch: "fix/undo" });
    await createTicket(userId, "FERN", { title: "e" });
    await updateProject(userId, await exactProject(), { parked: true });
    expect((await titles(userId, "  unDO ")).sort()).toEqual(["Undo gets stuck", "b", "c", "d"]);
    expect(await titles(userId, "fern-5")).toEqual(["e"]);
    expect(await titles(userId, "   ")).toEqual([]);
    const [card] = await findTickets(userId, "stuck");
    expect(card).toMatchObject({ key: "FERN", number: 1 });
    expect(card).not.toHaveProperty("description");
  });

  it("takes % and _ literally", async () => {
    const userId = await setup("100% sure", "1000 sure", "snake_case", "snakeXcase");
    expect(await titles(userId, "0%")).toEqual(["100% sure"]);
    expect(await titles(userId, "e_c")).toEqual(["snake_case"]);
    expect(await titles(userId, "\\")).toEqual([]);
  });

  it("puts the ref asked for first, then the newest change, narrows to a project and stops at 50", async () => {
    const userId = await setup("first", "about FERN-1", "third about FERN-1");
    await createProject(userId, { ...fern, key: "SIDE" });
    await createTicket(userId, "SIDE", { title: "side about FERN-1" });
    expect(await titles(userId, "FERN-1")).toEqual(["first", "side about FERN-1", "third about FERN-1", "about FERN-1"]);
    expect(await titles(userId, "about", "SIDE")).toEqual(["side about FERN-1"]);
    for (let i = 0; i < 51; i++) await createTicket(userId, "SIDE", { title: `many ${i}` });
    expect(await findTickets(userId, "many")).toHaveLength(50);
  });
});

it("keeps every change and search inside the person's own tickets", async () => {
  const owner = await setup("mine");
  await createTicket(owner, "FERN", { title: "mine deleted" });
  await deleteTicket(owner, await exactTicket(2));
  const other = (await makeUser()).id;
  const before = await rows();
  for (const change of [
    async () => patchTicket(other, await exactTicket(1), { branch: "x" }),
    async () => saveDescription(other, await exactTicket(1), { text: "x", baseRevision: 1 }),
    async () => saveShortText(other, await exactTicket(1), { field: "title", text: "x", previous: "mine" }),
    async () => setTicketStep(other, await exactTicket(1), "x", true),
    async () => addTicketNote(other, await exactTicket(1), "x", { kind: "OWNER" }),
    async () => updateTicketAtOnce(other, await exactTicket(1), { status: "DONE" }, { kind: "OWNER" }),
    async () => deleteTicket(other, await exactTicket(1)),
    async () => restoreTicket(other, await exactTicket(2)),
  ]) await expect(change()).rejects.toThrow(TicketNotFoundError);
  expect(await findTickets(other, "mine")).toEqual([]);
  expect(await findTickets(other, "FERN-1")).toEqual([]);
  expect(await rows()).toEqual(before);
});

describe("tickets in Doing", () => {
  it("lists them from every open project, without epics, deleted tickets, parked projects or other people's", async () => {
    const userId = await setup("backlog");
    const other = await setup("not mine");
    await createProject(userId, { ...fern, key: "SIDE", name: "Side" });
    await createProject(userId, { ...fern, key: "OLD", name: "Old" });
    const doing = { status: "DOING" };
    await createTicket(userId, "FERN", { title: "one", ...doing });
    await createTicket(userId, "FERN", { title: "epic", type: "EPIC", ...doing });
    await createTicket(userId, "FERN", { title: "gone", ...doing });
    await createTicket(userId, "SIDE", { title: "two", ...doing });
    await createTicket(userId, "OLD", { title: "parked", ...doing });
    await createTicket(other, "FERN", { title: "theirs", ...doing });
    await testDb.ticket.updateMany({ where: { title: "gone" }, data: { deletedAt: new Date() } });
    await testDb.project.updateMany({ where: { key: "OLD" }, data: { parkedAt: new Date() } });
    expect((await listDoingTickets(userId)).map((t) => `${t.key} ${t.title}`)).toEqual(["FERN one", "SIDE two"]);
  });
});

describe("tickets on Today", () => {
  const NOW = new Date("2026-12-24T12:00:00.000Z");
  const today = async (userId: string, now = NOW) => (await listTodayTickets(userId, now)).map((t) => t.title);
  const add = (userId: string, title: string, fields: object = {}, key = "FERN") => createTicket(userId, key, { title, ...fields });

  it("takes the open tickets marked for Today, due today or overdue", async () => {
    const userId = await setup("plain");
    await add(userId, "shown", { showOnToday: true });
    await add(userId, "due today", { dueDate: "2026-12-24" });
    await add(userId, "overdue", { dueDate: "2026-12-01", status: "DOING" });
    await add(userId, "due tomorrow", { dueDate: "2026-12-25" });
    await add(userId, "done", { dueDate: "2026-12-24", status: "DONE" });
    await add(userId, "deleted", { showOnToday: true });
    await deleteTicket(userId, await exactTicket(7));
    expect(await today(userId)).toEqual(["overdue", "due today", "shown"]);
  });

  it("leaves out epics, whatever their due date", async () => {
    const userId = await setup();
    await add(userId, "epic", { type: "EPIC", dueDate: "2026-12-01", showOnToday: true });
    expect(await today(userId)).toEqual([]);
  });

  it("leaves out parked projects", async () => {
    const userId = await setup();
    await add(userId, "parked", { showOnToday: true });
    await updateProject(userId, await exactProject(), { parked: true });
    expect(await today(userId)).toEqual([]);
  });

  it("reads the day in the person's own time zone", async () => {
    const userId = await setup();
    await add(userId, "the 25th", { dueDate: "2026-12-25" });
    await add(userId, "the 26th", { dueDate: "2026-12-26" });
    const evening = new Date("2026-12-24T17:00:00.000Z"); // Dec 25, 1 AM in Manila
    expect(await today(userId, evening)).toEqual([]);
    await testDb.preference.create({ data: { userId, timeZone: "Asia/Manila" } });
    expect(await today(userId, evening)).toEqual(["the 25th"]);
  });

  it("puts dated tickets first by date, then the rest by project, oldest first, and position", async () => {
    const userId = await setup();
    await createProject(userId, { key: "ABC", name: "Later", color: "#7a2fc2" });
    await add(userId, "later plain", { showOnToday: true }, "ABC");
    await add(userId, "first lower", { showOnToday: true });
    await add(userId, "first upper", { showOnToday: true });
    await add(userId, "later dated", { dueDate: "2026-12-20" }, "ABC");
    await add(userId, "first dated", { dueDate: "2026-12-20" });
    await add(userId, "oldest date", { dueDate: "2026-12-10" }, "ABC");
    expect(await today(userId)).toEqual(["oldest date", "first dated", "later dated", "first upper", "first lower", "later plain"]);
  });

  it("lists a project's undated tickets in Doing first, then Next, then Backlog, each by position", async () => {
    const userId = await setup();
    await createProject(userId, { key: "ABC", name: "Later", color: "#7a2fc2" });
    await add(userId, "other project", { showOnToday: true, status: "DOING" }, "ABC");
    for (const status of ["DOING", "BACKLOG", "NEXT"]) {
      for (const at of ["lower", "upper"]) await add(userId, `${status} ${at}`, { showOnToday: true, status });
    }
    expect(await today(userId)).toEqual([
      "DOING upper", "DOING lower", "NEXT upper", "NEXT lower", "BACKLOG upper", "BACKLOG lower", "other project",
    ]);
  });

  it("is only the person's own", async () => {
    const userId = await setup();
    await add(userId, "mine", { showOnToday: true });
    expect(await today((await makeUser()).id)).toEqual([]);
  });
});

describe("completing a ticket and undoing it", () => {
  const column = async (userId: string, status = "BACKLOG") =>
    (await listTickets(userId, "FERN")).filter((t) => t.status === status).map((t) => t.title);
  const idOf = async (number: number) => (await testDb.ticket.findFirstOrThrow({ where: { number } })).id;

  it("sets it to Done as a move does and says what it was", async () => {
    const userId = await setup("a", "b", "c"); // column: c, b, a
    await patchTicket(userId, await exactTicket(2), { showOnToday: true });
    expect(await completeTicket(userId, await exactTicket(2))).toEqual({ status: "BACKLOG", showOnToday: true, after: await idOf(3) });
    const done = await get(userId, 2);
    expect(done).toMatchObject({ status: "DONE", showOnToday: false, doneAt: expect.any(String) });
    expect(done.history.map((a) => a.text)).toEqual(["Created", "Moved to Done"]);
    expect(await completeTicket(userId, await exactTicket(3))).toEqual({ status: "BACKLOG", showOnToday: false, after: null });
  });

  it("puts back the status, the place and the Today setting", async () => {
    const userId = await setup();
    for (const title of ["a", "b", "c"]) await createTicket(userId, "FERN", { title, status: "DOING" });
    await patchTicket(userId, await exactTicket(2), { showOnToday: true });
    await undoComplete(userId, await exactTicket(2), await completeTicket(userId, await exactTicket(2)));
    expect(await column(userId, "DOING")).toEqual(["c", "b", "a"]);
    expect(await get(userId, 2)).toMatchObject({ status: "DOING", showOnToday: true, doneAt: null });
    await undoComplete(userId, await exactTicket(3), await completeTicket(userId, await exactTicket(3)));
    expect(await column(userId, "DOING")).toEqual(["c", "b", "a"]);
    expect(await get(userId, 3)).toMatchObject({ showOnToday: false });
  });

  it("puts it on top when the ticket that was above it has left the column", async () => {
    const userId = await setup("a", "b", "c", "d"); // column: d, c, b, a
    const before = await completeTicket(userId, await exactTicket(2));
    await deleteTicket(userId, await exactTicket(3));
    await undoComplete(userId, await exactTicket(2), before);
    expect(await column(userId)).toEqual(["b", "d", "a"]);
    const again = await completeTicket(userId, await exactTicket(1));
    await moveTicket(userId, await exactTicket(4), { status: "NEXT" });
    await undoComplete(userId, await exactTicket(1), again);
    expect(await column(userId)).toEqual(["a", "b"]);
  });

  it("changes nothing when the ticket is no longer Done", async () => {
    const userId = await setup("a", "b");
    const before = await completeTicket(userId, await exactTicket(1));
    await moveTicket(userId, await exactTicket(1), { status: "NEXT" });
    const now = await rows();
    const history = await testDb.ticketActivity.count();
    await undoComplete(userId, await exactTicket(1), { ...before, showOnToday: true });
    expect(await rows()).toEqual(now);
    expect(await testDb.ticketActivity.count()).toBe(history);
  });

  it("finds no missing, deleted or other person's ticket", async () => {
    const userId = await setup("a", "b");
    const before = await completeTicket(userId, await exactTicket(1));
    await deleteTicket(userId, await exactTicket(2));
    const other = (await makeUser()).id;
    const untouched = await rows();
    for (const [who, number] of [[userId, 9], [userId, 2], [other, 1]] as const) {
      await expect(completeTicket(who, await exactTicket(number))).rejects.toThrow(TicketNotFoundError);
      await expect(undoComplete(who, await exactTicket(number), before)).rejects.toThrow(TicketNotFoundError);
    }
    expect(await rows()).toEqual(untouched);
  });
});

describe("finding tickets by status", () => {
  it("filters before the limit of 50", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "many old", status: "DOING" });
    for (let i = 0; i < 50; i++) await createTicket(userId, "FERN", { title: `many ${i}` });
    const titles = async (status?: "DOING" | "DONE") => (await findTickets(userId, "many", undefined, status)).map((t) => t.title);
    expect(await titles()).not.toContain("many old");
    expect(await titles("DOING")).toEqual(["many old"]);
    expect(await titles("DONE")).toEqual([]);
  });
});

it("a description nested too deep to read is stored, and breaks neither the board nor Today", async () => {
  const userId = await setup("a");
  await patchTicket(userId, await exactTicket(1), { showOnToday: true });
  for (const [i, text] of [">".repeat(6000), `${"- ".repeat(9990)}[ ] a`].entries()) {
    expect(await saveDescription(userId, await exactTicket(1), { text, baseRevision: i + 1 })).toMatchObject({ ok: true, ticket: { description: text } });
    expect(await listTickets(userId, "FERN")).toMatchObject([{ steps: null }]);
    expect(await listTodayTickets(userId)).toMatchObject([{ steps: null }]);
  }
});

describe("a save that another change follows before its answer is read", () => {
  /** Runs `then` as soon as the next change is stored. */
  function rightAfter(then: () => Promise<unknown>) {
    const real = testDb.$transaction.bind(testDb) as (work: unknown) => Promise<unknown>;
    vi.spyOn(testDb, "$transaction").mockImplementationOnce((async (work: unknown) => {
      const result = await real(work);
      await then();
      return result;
    }) as never);
  }

  it("answers with the description and revision it stored, so typing on does not undo a tick", async () => {
    const userId = await setup("a");
    const one = await exactTicket(1);
    const typed = "- [ ] one\n- [ ] two";
    rightAfter(() => setTicketStep(userId, one, "one", true));
    const saved = await saveDescription(userId, one, { text: typed, baseRevision: 1 });
    expect(saved).toMatchObject({ ok: true, ticket: { description: typed, revision: 2, steps: { done: 0, total: 2 } } });
    if (!saved.ok) throw new Error("not saved");
    expect(await saveDescription(userId, one, { text: `${typed}\nmore`, baseRevision: saved.ticket.revision }))
      .toMatchObject({ ok: false, latest: { description: "- [x] one\n- [ ] two", revision: 3 } });
  });

  it.each(["title", "leftOff"] as const)("answers with the %s it stored", async (field) => {
    const userId = await setup("a");
    const one = await exactTicket(1);
    rightAfter(() => updateTicketAtOnce(userId, one, { [field]: { text: "theirs", previous: "mine" } }, { kind: "ASSISTANT", name: null }));
    expect(await saveShortText(userId, one, { field, text: "mine", previous: field === "title" ? "a" : "" })).toMatchObject({ ok: true, ticket: { [field]: "mine" } });
    expect(await saveShortText(userId, one, { field, text: "mine too", previous: "mine" })).toMatchObject({ ok: false, latest: { [field]: "theirs" } });
  });
});

describe("a move that also changes a field", () => {
  it("saves both, with a line of history for each", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "epic", type: "EPIC" });
    await createTicket(userId, "FERN", { title: "a" });
    const ref = await exactTicket(2);
    expect((await moveTicket(userId, ref, { status: "DOING", fields: { parent: 1 } })).ticket).toMatchObject({ status: "DOING", parent: 1 });
    expect((await moveTicket(userId, ref, { status: "DOING", fields: { priority: "URGENT", type: "BUG", parent: null } })).ticket).toMatchObject({ priority: "URGENT", type: "BUG", parent: null });
    const { history } = await getTicket(userId, ref);
    expect(history.map((h) => h.text)).toContain("Moved to Doing");
    expect(history.some((h) => /Priority set to Urgent/.test(h.text))).toBe(true);
  });

  it("saves neither when the field is refused", async () => {
    const userId = await setup();
    await createTicket(userId, "FERN", { title: "a" });
    const ref = await exactTicket(1);
    await expect(moveTicket(userId, ref, { status: "DONE", fields: { parent: 9 } })).rejects.toThrow();
    await expect(moveTicket(userId, ref, { status: "DONE", fields: { title: "x" } as never })).rejects.toThrow();
    expect(await getTicket(userId, ref)).toMatchObject({ status: "BACKLOG", doneAt: null, parent: null });
    expect((await getTicket(userId, ref)).history.map((h) => h.text)).toEqual(["Created"]);
  });
});
