// A deleted project's code can be used again, and its numbers and revisions start over. A tab that still shows the old ticket must not change the new one.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({ requireUser: async () => ({ id: session.id }) }));

import { addProject, editProject, removeProject } from "./projects";
import {
  addTicket, bringBackTicket, editTicket, fetchTicket, finishTicket, relocateTicket, removeTicket, saveTicketDescription, saveTicketShortText, undoFinishTicket,
} from "./tickets";

const missing = { ok: false, rejected: "missing" };
const before = { status: "BACKLOG", showOnToday: true, after: null } as const;
const stored = async () => [await testDb.project.findMany(), await testDb.ticket.findMany(), await testDb.ticketActivity.count()];

async function make() {
  const project = await addProject({ key: "FERN", name: "Fern", color: "#7a2fc2" });
  if (!project.ok) throw new Error("not made");
  const ticket = await addTicket({ key: "FERN", id: project.project.id }, { title: "Same title", description: "- [ ] a", showOnToday: true });
  if (!ticket.ok) throw new Error("not made");
  return { project: { key: "FERN", id: project.project.id }, ticket: { key: "FERN", number: ticket.ticket.number, id: ticket.ticket.id } };
}
type Made = Awaited<ReturnType<typeof make>>;

/** Every browser write to a ticket that exists. */
const writes = (ref: Made["ticket"]) => [
  () => saveTicketDescription(ref, { text: "- [x] a", baseRevision: 1 }),
  () => saveTicketShortText(ref, { field: "title", text: "Old", previous: "Same title" }),
  () => saveTicketShortText(ref, { field: "leftOff", text: "Old", previous: "" }),
  () => relocateTicket(ref, { status: "DOING" }),
  () => editTicket(ref, { branch: "old" }),
  () => finishTicket(ref),
  () => undoFinishTicket(ref, before),
  () => removeTicket(ref),
  () => bringBackTicket(ref),
];

let old: Made;
beforeEach(async () => {
  await resetDb();
  session.id = (await makeUser()).id;
  old = await make();
});

describe("a ticket whose project was deleted and made again with the same code", () => {
  it("is missing from every write, and the new ticket stays as it is", async () => {
    expect(await removeProject(old.project, "FERN")).toEqual({ ok: true });
    const now = await make();
    expect(now.ticket).toMatchObject({ key: old.ticket.key, number: old.ticket.number });
    const was = await stored();
    for (const write of writes(old.ticket)) expect(await write(), String(write)).toEqual(missing);
    expect(await stored()).toEqual(was);
    // The new one can be changed.
    expect(await saveTicketDescription(now.ticket, { text: "new", baseRevision: 1 })).toMatchObject({ ok: true });
  });

  it("cannot be brought back in place of a deleted new one, and Undo restores that very ticket", async () => {
    await removeProject(old.project, "FERN");
    const now = await make();
    await removeTicket(now.ticket);
    expect(await bringBackTicket(old.ticket)).toEqual(missing);
    expect(await fetchTicket(now.ticket)).toEqual(missing);
    expect(await bringBackTicket(now.ticket)).toMatchObject({ ok: true, ticket: { id: now.ticket.id } });
  });
});

it("a stale edit or delete of a project leaves the new one with its code alone", async () => {
  await removeProject(old.project, "FERN");
  await make();
  const was = await stored();
  expect(await editProject(old.project, { name: "Old", parked: true })).toEqual(missing);
  expect(await removeProject(old.project, "FERN")).toEqual(missing);
  expect(await stored()).toEqual(was);
});

it("another account's ids are missing, also when both accounts have the same code", async () => {
  session.id = (await makeUser()).id;
  await make();
  const was = await stored();
  for (const write of writes(old.ticket)) expect(await write(), String(write)).toEqual(missing);
  expect(await editProject(old.project, { name: "x" })).toEqual(missing);
  expect(await removeProject(old.project, "FERN")).toEqual(missing);
  expect(await stored()).toEqual(was);
});

it("a write without an id is refused", async () => {
  const was = await stored();
  for (const id of [undefined, null, 1, "", { not: "" }, "a\u0000", "x".repeat(101)] as never[]) {
    for (const write of writes({ ...old.ticket, id })) expect(await write(), JSON.stringify(id)).toMatchObject({ ok: false, rejected: "invalid" });
    expect(await editProject({ key: "FERN", id }, { name: "x" })).toMatchObject({ ok: false, rejected: "invalid" });
    expect(await removeProject({ key: "FERN", id }, "FERN")).toMatchObject({ ok: false, rejected: "invalid" });
  }
  expect(await stored()).toEqual(was);
});

it("a new ticket written for the old project is not filed under the new one", async () => {
  await removeProject(old.project, "FERN");
  const now = await make();
  const was = await stored();
  expect(await addTicket(old.project, { title: "Late", blockedBy: [1] })).toEqual(missing);
  for (const id of [undefined, null, 1, ""] as never[]) expect(await addTicket({ key: "FERN", id }, { title: "Late" })).toMatchObject({ ok: false, rejected: "invalid" });
  expect(await stored()).toEqual(was);
  expect(await addTicket(now.project, { title: "In time" })).toMatchObject({ ok: true });
});
