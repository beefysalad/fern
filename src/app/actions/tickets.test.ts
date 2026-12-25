import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exactProject, makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({ requireUser: async () => ({ id: session.id }) }));

import { addProject, editProject, fetchProjects, removeProject } from "./projects";
import {
  addNote, addTicket, bringBackTicket, editNote, editTicket, fetchTicket, fetchTickets, relocateTicket, removeNote, removeTicket, saveTicketDescription, saveTicketShortText, undoTickets,
  searchTickets,
} from "./tickets";

const fern = { key: "FERN", name: "Fern", color: "#7a2fc2" };
let one = { key: "FERN", number: 1, id: "" };
let project = { key: "FERN", id: "" };
const missing = { ok: false, rejected: "missing" };
const invalid = (message: unknown = expect.stringMatching(/^[A-Z].{5,200}$/)) => ({ ok: false, rejected: "invalid", message });

beforeEach(async () => {
  await resetDb();
  session.id = (await makeUser()).id;
  expect(await addProject(fern)).toMatchObject({ ok: true, project: { key: "FERN" } });
  expect(await addTicket(await exactProject(), { title: "First", description: "- [ ] a" })).toMatchObject({ ok: true, ticket: { number: 1 } });
  const { id, projectId } = await testDb.ticket.findFirstOrThrow();
  [one, project] = [{ ...one, id }, { ...project, id: projectId }];
});
afterEach(() => vi.restoreAllMocks());

it("each action gives back what it did", async () => {
  expect(await fetchProjects()).toMatchObject({ ok: true, projects: [{ key: "FERN", total: 1 }] });
  expect(await editProject(project, { name: "Fern app" })).toMatchObject({ ok: true, project: { name: "Fern app" } });
  expect(await fetchTickets("FERN")).toMatchObject({ ok: true, tickets: [{ title: "First" }] });
  expect(await fetchTicket(one)).toMatchObject({ ok: true, ticket: { description: "- [ ] a", revision: 1 } });
  expect(await relocateTicket(one, { status: "DOING", place: "top" })).toMatchObject({ ok: true, ticket: { status: "DOING" } });
  expect(await editTicket(one, { branch: "fix/undo" })).toMatchObject({ ok: true, ticket: { branch: "fix/undo" } });
  expect(await searchTickets("FIRST")).toMatchObject({ ok: true, tickets: [{ number: 1 }] });
  expect(await searchTickets("first", "FERN")).toMatchObject({ ok: true, tickets: [{ number: 1 }] });
  expect(await removeTicket(one)).toEqual({ ok: true });
  expect(await fetchTicket(one)).toEqual(missing);
  expect(await bringBackTicket(one)).toMatchObject({ ok: true, ticket: { number: 1, branch: "fix/undo" } });
});

it("a move says what it did, and Undo takes only that", async () => {
  const moved = await relocateTicket(one, { status: "DONE" });
  if (!moved.ok) throw new Error("not moved");
  expect(await undoTickets("FERN", [moved.was])).toMatchObject({ ok: true, tickets: [{ status: "BACKLOG", doneAt: null }] });
  expect(await undoTickets("FERN", [{ ...moved.was, before: { ...moved.was.before, wontDo: true } }])).toEqual(invalid("That is not a ticket's state"));
  for (const bad of [null, [], "x", [{}], [{ ...moved.was, above: 1 }]] as never[]) expect(await undoTickets("FERN", bad)).toEqual(invalid());
  await relocateTicket(one, { status: "NEXT" });
  expect(await undoTickets("FERN", [moved.was])).toEqual(invalid("FERN-1: It was changed since, so nothing was put back"));
});

it("a text save says whether it was stored, and gives the newer ticket when it was not", async () => {
  expect(await saveTicketDescription(one, { text: "mine", baseRevision: 1 })).toMatchObject({ ok: true, ticket: { description: "mine", revision: 2 } });
  expect(await saveTicketDescription(one, { text: "late", baseRevision: 1 })).toMatchObject({ ok: false, latest: { description: "mine", revision: 2 } });
  expect(await saveTicketShortText(one, { field: "title", text: " Second ", previous: "First" })).toMatchObject({ ok: true, ticket: { title: "Second" } });
  expect(await saveTicketShortText(one, { field: "title", text: "Third", previous: "First" })).toMatchObject({ ok: false, latest: { title: "Second" } });
});

it("deleting a project needs its code typed, and takes it with its tickets", async () => {
  expect(await removeProject(project, "fern")).toEqual(invalid("Type the short code to delete this project"));
  expect(await testDb.project.count()).toBe(1);
  expect(await removeProject(project, "FERN")).toEqual({ ok: true });
  expect(await testDb.ticket.count()).toBe(0);
});

it("notes are added, changed and deleted", async () => {
  const added = await addNote(one, " first ");
  expect(added).toMatchObject({ ok: true, ticket: { notes: [{ text: "first", actor: "OWNER" }] } });
  const id = added.ok ? added.ticket.notes[0].id : "";
  expect(await editNote(one, id, { text: "second", previous: "first" })).toMatchObject({ ok: true, ticket: { notes: [{ text: "second" }] } });
  expect(await editNote(one, id, { text: "third", previous: "first" })).toEqual(invalid("That note changed since you opened it"));
  expect(await removeNote(one, id, "second")).toMatchObject({ ok: true, ticket: { notes: [] } });
  expect(await removeNote(one, id, "second")).toEqual(invalid("That note cannot be changed"));
});

describe("someone else's project", () => {
  it("is missing from every action, and stays as it was", async () => {
    const before = [await testDb.project.findMany(), await testDb.ticket.findMany()];
    session.id = (await makeUser()).id;
    expect(await fetchProjects()).toEqual({ ok: true, projects: [] });
    expect(await searchTickets("First")).toEqual({ ok: true, tickets: [] });
    for (const result of [
      await editProject(project, { name: "x" }), await removeProject(project, "FERN"), await fetchTickets("FERN"), await fetchTicket(one),
      await addTicket(project, { title: "x" }), await relocateTicket(one, { status: "DONE" }), await editTicket(one, { type: "BUG" }),
      await saveTicketDescription(one, { text: "x", baseRevision: 1 }), await saveTicketShortText(one, { field: "title", text: "x", previous: "First" }),
      await removeTicket(one), await bringBackTicket(one), await addNote(one, "x"), await editNote(one, "n", { text: "x", previous: "" }), await removeNote(one, "n", ""),
    ]) expect(result).toEqual(missing);
    expect([await testDb.project.findMany(), await testDb.ticket.findMany()]).toEqual(before);
  });
});

describe("bad input", () => {
  it("comes back as invalid with the sentence to show", async () => {
    expect(await addProject(fern)).toEqual(invalid("You already use that short code"));
    expect(await addProject({ ...fern, key: "NEW" })).toEqual(invalid("A short code is 2 to 5 capital letters, and not NEW"));
    expect(await editProject(project, { name: " " })).toEqual(invalid("A name is needed"));
    expect(await addTicket(project, { title: "" })).toEqual(invalid("A title is needed"));
    expect(await editTicket(one, { pageId: "nope" })).toEqual(invalid("Page not found"));
    expect(await editTicket(one, { blockedBy: [1] })).toEqual(invalid("That would make the tickets block each other"));
    expect(await editTicket(one, { prUrl: "https://example.com" })).toEqual(invalid("A pull request link looks like https://github.com/owner/repo/pull/1"));
    expect(await saveTicketDescription(one, { text: "x".repeat(20_001), baseRevision: 1 })).toEqual(invalid("A description is at most 20000 characters"));
    expect(await saveTicketShortText(one, { field: "title", text: " ", previous: "First" })).toEqual(invalid());
  });

  it("of any shape is refused before the database is asked", async () => {
    const reads = vi.spyOn(testDb.project, "findFirst");
    const transaction = vi.spyOn(testDb, "$transaction");
    const query = vi.spyOn(testDb, "$queryRaw");
    const refs = [null, undefined, "FERN-1", {}, { key: "FERN" }, { key: { not: "" }, number: 1 }, { key: "FERN", number: "1" }, { key: "FERN", number: 1.5 },
      { key: "FERN", number: 0 }, { key: "FERN", number: 2 ** 31 }, { key: "FERN\u0000", number: 1 }, { key: "FERN", number: { gt: 0 } }]
      .map((ref) => (ref && typeof ref === "object" ? { ...ref, id: one.id } : ref)) as never[];
    for (const ref of refs) {
      for (const result of [
        await fetchTicket(ref), await relocateTicket(ref, { status: "DONE" }), await editTicket(ref, {}), await removeTicket(ref), await bringBackTicket(ref),
        await saveTicketDescription(ref, { text: "x", baseRevision: 1 }), await saveTicketShortText(ref, { field: "title", text: "x", previous: "" }),
        await addNote(ref, "x"), await editNote(ref, "n", { text: "x", previous: "" }), await removeNote(ref, "n", ""),
      ]) expect(result, JSON.stringify(ref)).toEqual(invalid());
    }
    for (const key of [null, undefined, 1, { not: "" }, "FERN\u0000", "toolong"] as never[]) {
      for (const result of [await fetchTickets(key), await addTicket({ ...project, key }, { title: "x" }), await editProject({ ...project, key }, {}), await removeProject({ ...project, key }, "FERN"), await editProject(key, {})]) {
        expect(result, JSON.stringify(key)).toEqual(invalid());
      }
    }
    for (const bad of [null, undefined, "x", 1, []] as never[]) {
      for (const result of [
        await addProject(bad), await editProject(project, bad), await addTicket(project, bad), await relocateTicket(one, bad), await editTicket(one, bad),
        await saveTicketDescription(one, bad), await saveTicketShortText(one, bad),
        await editNote(one, "n", bad), ...(typeof bad === "string" ? [] : [await addNote(one, bad), await removeNote(one, bad, "")]),
      ]) expect(result, JSON.stringify(bad)).toEqual(invalid());
    }
    expect(await relocateTicket(one, { status: "DONE", place: { before: 1 } } as never)).toEqual(invalid());
    expect(await removeProject(project, null as never)).toEqual(invalid());
    for (const [q, key] of [[null], [{}], ["x".repeat(201)], ["x", 1], ["x", { not: "" }]] as never[][]) expect(await searchTickets(q, key)).toEqual(invalid());
    expect(reads).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
});

it("an unexpected error is thrown on, never turned into a message", async () => {
  vi.spyOn(testDb, "$transaction").mockRejectedValue(new Error("connection to 10.0.0.1 refused"));
  vi.spyOn(testDb.project, "findFirst").mockRejectedValue(new TypeError("undefined is not a function"));
  await expect(editTicket(one, {})).rejects.toThrow("connection to");
  await expect(editProject(project, {})).rejects.toThrow("connection to");
  await expect(fetchTickets("FERN")).rejects.toThrow(TypeError);
});
