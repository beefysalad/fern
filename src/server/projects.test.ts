import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactProject, exactTicket, makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { createProject, deleteProject, listProjects, ProjectNotFoundError, updateProject } from "./projects";
import { createTicket, getTicket, listTickets, moveTicket, TicketNotFoundError } from "./tickets";

beforeEach(resetDb);

const fern = { key: "FERN", name: "Fern", color: "#7a2fc2" };
const person = async () => (await makeUser()).id;
async function withProject() {
  const userId = await person();
  await createProject(userId, fern);
  return userId;
}
const softDelete = (userId: string, number: number) => testDb.ticket.updateMany({ where: { userId, number }, data: { deletedAt: new Date() } });

describe("projects", () => {
  it("creates a project with no tickets", async () => {
    const userId = await person();
    const made = await createProject(userId, { ...fern, name: "  Fern  ", description: "  A planner ", repoUrl: "" });
    expect(made).toEqual({
      id: expect.any(String), key: "FERN", name: "Fern", color: "#7a2fc2", description: "A planner", repoUrl: null, parked: false, pinnedAt: null, logo: null,
      open: 0, doing: 0, done: 0, total: 0, current: null,
      next: 0, backlog: 0, overdue: 0, blocked: 0, nextDue: null, focus: [], due: [],
      today: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), lastActivity: expect.any(String),
    });
    expect(await listProjects(userId)).toEqual([made]);
  });

  it("refuses a short code already in use, also when two requests race", async () => {
    const userId = await person();
    const results = await Promise.allSettled([createProject(userId, fern), createProject(userId, fern)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")?.reason.message).toBe("You already use that short code");
    await expect(createProject(userId, fern)).rejects.toThrow(/^You already use that short code$/);
    expect(await testDb.project.count()).toBe(1);
    // Another person can use the same one.
    await expect(createProject(await person(), fern)).resolves.toMatchObject({ key: "FERN" });
  });

  it("refuses NEW as a short code", async () => {
    await expect(createProject(await person(), { ...fern, key: "NEW" })).rejects.toThrow(/not NEW/);
    expect(await testDb.project.count()).toBe(0);
  });

  it("edits a project but never its short code", async () => {
    const userId = await withProject();
    await expect(updateProject(userId, await exactProject(), { key: "OTHER" })).rejects.toThrow(/Unknown field: key/);
    const edited = await updateProject(userId, await exactProject(), { name: "Fern app", color: "#2383e2", description: "Notes", repoUrl: "https://github.com/a/b" });
    expect(edited).toMatchObject({ key: "FERN", name: "Fern app", color: "#2383e2", description: "Notes", repoUrl: "https://github.com/a/b" });
    // Fields left out of a patch are kept, and an empty one is cleared.
    expect(await updateProject(userId, await exactProject(), { repoUrl: "" })).toMatchObject({ name: "Fern app", description: "Notes", repoUrl: null });
  });

  it("parks and unparks, listing active projects first, each by age", async () => {
    const userId = await person();
    for (const key of ["AA", "BB", "CC"]) await createProject(userId, { ...fern, key });
    const keys = async () => (await listProjects(userId)).map((p) => `${p.key}${p.parked ? " parked" : ""}`);
    expect((await updateProject(userId, await exactProject("AA"), { parked: true })).parked).toBe(true);
    const parkedAt = (await testDb.project.findFirstOrThrow({ where: { userId, key: "AA" } })).parkedAt;
    await updateProject(userId, await exactProject("AA"), { parked: true });
    expect((await testDb.project.findFirstOrThrow({ where: { userId, key: "AA" } })).parkedAt).toEqual(parkedAt);
    expect(await keys()).toEqual(["BB", "CC", "AA parked"]);
    await updateProject(userId, await exactProject("AA"), { parked: false });
    expect(await keys()).toEqual(["AA", "BB", "CC"]);
  });

  it("pins and unpins, keeping the first moment, and the pin outlives parking", async () => {
    const userId = await person();
    await createProject(userId, fern);
    const change = async (patch: object) => (await updateProject(userId, await exactProject(), patch)).pinnedAt;
    const first = await change({ pinned: true });
    expect(first).toEqual(expect.any(String));
    expect(await change({ pinned: true })).toBe(first);
    expect(await change({ parked: true })).toBe(first);
    expect(await change({ parked: false, name: "Fern app" })).toBe(first);
    expect((await listProjects(userId))[0].pinnedAt).toBe(first);
    expect(await change({ pinned: false })).toBeNull();
  });

  it("does not pin another person's project", async () => {
    const userId = await person();
    await createProject(userId, fern);
    await expect(updateProject(await person(), await exactProject(), { pinned: true })).rejects.toThrow();
    expect((await testDb.project.findFirstOrThrow({ where: { userId } })).pinnedAt).toBeNull();
  });

  it("counts live tickets and shows the most recently updated one in Doing", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "first", status: "DOING" });
    await createTicket(userId, "FERN", { title: "second", status: "DOING" });
    await createTicket(userId, "FERN", { title: "waiting" });
    await createTicket(userId, "FERN", { title: "shipped", status: "DONE" });
    await createTicket(userId, "FERN", { title: "gone", status: "DOING" });
    await softDelete(userId, 5);
    await testDb.ticket.updateMany({ where: { userId, number: 1 }, data: { leftOff: "halfway" } });
    const [project] = await listProjects(userId);
    expect(project).toMatchObject({ open: 3, doing: 2, done: 1, total: 4, current: { number: 1, title: "first", leftOff: "halfway" } });
  });

  it("says what is late, blocked, due and next, by the day in the person's time zone", async () => {
    const userId = await withProject();
    // Already the 11th in Manila.
    const now = new Date("2027-01-10T20:00:00Z");
    await testDb.preference.upsert({ where: { userId }, create: { userId, timeZone: "Asia/Manila" }, update: { timeZone: "Asia/Manila" } });
    const make = (title: string, more: object = {}) => createTicket(userId, "FERN", { title, ...more });
    await make("late", { dueDate: "2027-01-10", priority: "HIGH" });
    await make("today", { dueDate: "2027-01-11", status: "NEXT", blockedBy: [1] });
    await make("two weeks", { dueDate: "2027-01-25" });
    await make("later", { dueDate: "2027-01-26" });
    await make("done late", { dueDate: "2027-01-01", status: "DONE" });
    await make("epic", { dueDate: "2027-01-01", type: "EPIC" });
    await make("was blocked", { status: "NEXT", blockedBy: [5] });
    const [project] = await listProjects(userId, now);
    expect(project).toMatchObject({ today: "2027-01-11", next: 2, backlog: 3, overdue: 1, blocked: 1, nextDue: { number: 2, title: "today", dueDate: "2027-01-11" } });
    expect(project.due.map((t) => [t.number, t.blocked])).toEqual([[1, false], [2, true], [3, false]]);
    expect(project.due[0]).toEqual({ number: 1, title: "late", type: "IDEA", priority: "HIGH", dueDate: "2027-01-10", blocked: false });
  });

  it("puts up to two tickets of Doing on the card, or else what is next in its own order", async () => {
    const userId = await withProject();
    for (const title of ["a", "b", "c"]) await createTicket(userId, "FERN", { title, status: "NEXT" });
    const focus = async () => (await listProjects(userId))[0].focus.map((t) => t.title);
    expect(await focus()).toEqual(["c", "b"]);
    await moveTicket(userId, await exactTicket(1), { status: "DOING" });
    expect(await focus()).toEqual(["a"]);
    expect((await listProjects(userId))[0].focus[0]).toEqual({ number: 1, title: "a", type: "IDEA", leftOff: "", status: "DOING" });
  });

  it("knows when anything in a project last changed, a note included", async () => {
    const userId = await withProject();
    const last = async () => (await listProjects(userId))[0].lastActivity;
    const { createdAt } = await testDb.project.findFirstOrThrow();
    expect(await last()).toBe(createdAt.toISOString());
    await createTicket(userId, "FERN", { title: "a" });
    await testDb.ticketActivity.updateMany({ data: { createdAt: new Date("2030-01-01T00:00:00Z") } });
    expect(await last()).toBe("2030-01-01T00:00:00.000Z");
    await testDb.ticketActivity.updateMany({ data: { kind: "NOTE", editedAt: new Date("2031-01-01T00:00:00Z") } });
    expect(await last()).toBe("2031-01-01T00:00:00.000Z");
    await softDelete(userId, 1);
    expect(await last()).toBe(createdAt.toISOString());
  });

  it("leaves epics out of the counts, and Won't do out of what is done", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "open" });
    await createTicket(userId, "FERN", { title: "shipped", status: "DONE" });
    await createTicket(userId, "FERN", { title: "dropped", status: "DONE", wontDo: true });
    await createTicket(userId, "FERN", { title: "epic", type: "EPIC", status: "DOING" });
    expect((await listProjects(userId))[0]).toMatchObject({ open: 1, doing: 0, done: 1, total: 2, current: null });
  });

  it("deletes a project and its tickets only when the short code is typed", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "a" });
    await createTicket(userId, "FERN", { title: "b", blockedBy: [1] });
    for (const confirm of ["fern", "", "Fern"]) {
      await expect(deleteProject(userId, await exactProject(), confirm)).rejects.toThrow(/^Type the short code to delete this project$/);
    }
    expect(await testDb.ticket.count()).toBe(2);
    await deleteProject(userId, await exactProject(), "FERN");
    expect([await testDb.project.count(), await testDb.ticket.count(), await testDb.ticketActivity.count()]).toEqual([0, 0, 0]);
  });

  it("is invisible to another person", async () => {
    const owner = await withProject();
    const other = await person();
    await createTicket(owner, "FERN", { title: "mine" });
    const before = await testDb.project.findMany();
    expect(await listProjects(other)).toEqual([]);
    await expect(updateProject(other, await exactProject(), { name: "theirs" })).rejects.toThrow(ProjectNotFoundError);
    await expect(deleteProject(other, await exactProject(), "FERN")).rejects.toThrow(ProjectNotFoundError);
    await expect(listTickets(other, "FERN")).rejects.toThrow(ProjectNotFoundError);
    await expect(getTicket(other, { key: "FERN", number: 1 })).rejects.toThrow(TicketNotFoundError);
    await expect(moveTicket(other, await exactTicket(1), { status: "DONE" })).rejects.toThrow(TicketNotFoundError);
    expect(await testDb.project.findMany()).toEqual(before);
    expect(await testDb.ticket.findFirstOrThrow()).toMatchObject({ status: "BACKLOG" });
  });
});

describe("creating tickets", () => {
  it("gives a plain ticket its defaults and logs it", async () => {
    const userId = await withProject();
    const made = await createTicket(userId, "FERN", { title: " Fix undo " });
    expect(made).toMatchObject({
      key: "FERN", number: 1, title: "Fix undo", status: "BACKLOG", type: "IDEA", priority: null, leftOff: "", description: "", revision: 1,
      showOnToday: false, doneAt: null, prUrl: null, branch: null, dueDate: null, size: null, labels: [], blockedBy: [], waitsOn: [],
      shipsIn: null, environment: null, pageId: null, page: null, linkUrl: null, steps: null,
    });
    expect(made.history).toEqual([{ id: expect.any(String), actor: "OWNER", actorName: null, text: "Created", createdAt: expect.any(String) }]);
    expect(await getTicket(userId, { key: "FERN", number: 1 })).toEqual(made);
  });

  it("stores every optional field and the Markdown exactly as typed", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "blocker" });
    const page = await testDb.page.create({ data: { userId, title: "Notes" } });
    const fields = {
      type: "BUG", priority: "HIGH", prUrl: "https://github.com/a/b/pull/7", branch: "fix/undo", dueDate: "2026-12-31", size: "SMALL",
      labels: ["ui", "undo"], blockedBy: [1], shipsIn: "1.2.0", environment: "Safari", pageId: page.id, linkUrl: "https://example.com",
      showOnToday: true,
    };
    const description = "  - [x] one\n- [ ] two\n\n";
    const made = await createTicket(userId, "FERN", { title: "full", description, status: "NEXT", ...fields }, { kind: "ASSISTANT", name: "Claude" });
    expect(made).toMatchObject({
      ...fields, description, status: "NEXT", waitsOn: [1], steps: { done: 1, total: 2 }, page: { id: page.id, title: "Notes", trashed: false },
    });
    expect(made.history).toMatchObject([{ actor: "ASSISTANT", actorName: "Claude", text: "Created" }]);
    await testDb.page.update({ where: { id: page.id }, data: { deletedAt: new Date(), trashRootId: page.id } });
    expect((await getTicket(userId, { key: "FERN", number: 2 })).page).toMatchObject({ trashed: true });
  });

  it("starts a ticket filed as Done as finished and off Today", async () => {
    const userId = await withProject();
    const made = await createTicket(userId, "FERN", { title: "done already", status: "DONE", showOnToday: true });
    expect(made).toMatchObject({ status: "DONE", showOnToday: false, doneAt: expect.any(String) });
  });

  it("writes nothing into another person's project, which looks like a missing one", async () => {
    await withProject();
    const other = await person();
    for (const key of ["FERN", "NOPE"]) {
      await expect(createTicket(other, key, { title: "sneaky" })).rejects.toThrow(ProjectNotFoundError);
    }
    expect([await testDb.ticket.count(), await testDb.ticketActivity.count()]).toEqual([0, 0]);
    expect((await testDb.project.findFirstOrThrow()).nextNumber).toBe(1);
  });

  it("only takes the person's own page", async () => {
    const userId = await withProject();
    const theirs = await testDb.page.create({ data: { userId: await person() } });
    for (const pageId of [theirs.id, "missing"]) {
      await expect(createTicket(userId, "FERN", { title: "t", pageId })).rejects.toThrow(/^Page not found$/);
    }
    expect(await testDb.ticket.count()).toBe(0);
    expect((await testDb.project.findFirstOrThrow()).nextNumber).toBe(1);
  });

  it("only takes a live ticket of the same project as the blocker", async () => {
    const userId = await withProject();
    await createProject(userId, { ...fern, key: "SIDE" });
    for (const title of ["a", "b"]) await createTicket(userId, "SIDE", { title });
    await createTicket(userId, "FERN", { title: "deleted" });
    await softDelete(userId, 1);
    // 1 is deleted here and alive in SIDE; 2 exists only in SIDE.
    await testDb.ticket.updateMany({ where: { userId, number: 1, project: { key: "SIDE" } }, data: { deletedAt: null } });
    for (const blockedBy of [[1], [2]]) {
      await expect(createTicket(userId, "FERN", { title: "t", blockedBy })).rejects.toThrow(/^No ticket with that number in this project$/);
    }
    expect(await testDb.ticket.count({ where: { project: { key: "FERN" } } })).toBe(1);
  });

  it("shows who a ticket waits on only while the blocker is open", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "blocker" });
    await createTicket(userId, "FERN", { title: "blocked", blockedBy: [1] });
    const blocked = () => getTicket(userId, { key: "FERN", number: 2 });
    expect(await blocked()).toMatchObject({ blockedBy: [1], waitsOn: [1] });
    await moveTicket(userId, await exactTicket(1), { status: "DONE" });
    expect(await blocked()).toMatchObject({ blockedBy: [1], waitsOn: [] });
    await moveTicket(userId, await exactTicket(1), { status: "NEXT" });
    await softDelete(userId, 1);
    expect(await blocked()).toMatchObject({ blockedBy: [], waitsOn: [] });
  });

  it("numbers parallel creations 1 to 10 and never reuses a number", async () => {
    const userId = await withProject();
    const made = await Promise.all(Array.from({ length: 10 }, (_, i) => createTicket(userId, "FERN", { title: `t${i}` })));
    expect(made.map((t) => t.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await testDb.ticket.deleteMany({ where: { userId, number: 10 } });
    expect((await createTicket(userId, "FERN", { title: "next" })).number).toBe(11);
  });

  it("lists step counts without descriptions and hides deleted tickets", async () => {
    const userId = await withProject();
    await createTicket(userId, "FERN", { title: "a", description: "- [x] one\n\n```\n- [ ] code\n```\n" });
    await createTicket(userId, "FERN", { title: "b" });
    await softDelete(userId, 2);
    const cards = await listTickets(userId, "FERN");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ number: 1, steps: { done: 1, total: 1 } });
    expect(cards[0]).not.toHaveProperty("description");
    await expect(getTicket(userId, { key: "FERN", number: 2 })).rejects.toThrow(/^Ticket not found$/);
  });
});
