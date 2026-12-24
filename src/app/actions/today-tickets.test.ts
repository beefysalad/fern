import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactProject, makeUser, resetDb, testDb } from "@/test/db";

const session = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
vi.mock("@/server/session", () => ({ requireUser: async () => ({ id: session.id }) }));

import { addProject } from "./projects";
import { addTicket, fetchTodayTickets, finishTicket, undoFinishTicket } from "./tickets";

let one = { key: "FERN", number: 1, id: "" };
const missing = { ok: false, rejected: "missing" };

beforeEach(async () => {
  await resetDb();
  session.id = (await makeUser()).id;
  await addProject({ key: "FERN", name: "Fern", color: "#7a2fc2" });
  await addTicket(await exactProject(), { title: "First", showOnToday: true });
  one = { ...one, id: (await testDb.ticket.findFirstOrThrow()).id };
});

describe("tickets on Today", () => {
  it("lists them, finishes one and puts it back", async () => {
    expect(await fetchTodayTickets()).toMatchObject({ ok: true, tickets: [{ title: "First" }] });
    const done = await finishTicket(one);
    expect(done).toEqual({ ok: true, before: { status: "BACKLOG", showOnToday: true, after: null } });
    expect(await fetchTodayTickets()).toEqual({ ok: true, tickets: [] });
    expect(await undoFinishTicket(one, { status: "BACKLOG", showOnToday: true, after: null })).toEqual({ ok: true });
    expect(await fetchTodayTickets()).toMatchObject({ ok: true, tickets: [{ status: "BACKLOG", showOnToday: true }] });
  });

  it("checks what the browser sends back", async () => {
    await finishTicket(one);
    const before = { status: "BACKLOG", showOnToday: true, after: null };
    const stored = await testDb.ticket.findMany();
    for (const bad of [null, "x", { ...before, status: "GONE" }, { ...before, showOnToday: "yes" }, { ...before, after: 3 }, { status: "NEXT" }]) {
      expect(await undoFinishTicket(one, bad as never)).toEqual({ ok: false, rejected: "invalid", message: expect.stringMatching(/^[A-Z].{5,200}$/) });
    }
    expect(await finishTicket({ ...one, key: "fern" })).toMatchObject({ ok: false, rejected: "invalid" });
    expect(await testDb.ticket.findMany()).toEqual(stored);
  });

  it("finds no one else's ticket", async () => {
    session.id = (await makeUser()).id;
    expect(await fetchTodayTickets()).toEqual({ ok: true, tickets: [] });
    expect(await finishTicket(one)).toEqual(missing);
    expect(await undoFinishTicket(one, { status: "BACKLOG", showOnToday: true, after: null })).toEqual(missing);
  });
});
