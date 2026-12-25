import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";
import { createProject } from "./projects";
import { exportProject } from "./ticket-export";
import { addTicketNote } from "./ticket-notes";
import { createTicket, deleteTicket } from "./tickets";

beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

describe("a project as Markdown", () => {
  it("has every field that is set, sub-tickets and notes, by number, without deleted tickets", async () => {
    const user = (await makeUser()).id;
    const project = await createProject(user, { key: "APP", name: "App", color: "#2383e2", description: "What it is", repoUrl: "https://github.com/me/app" });
    await createTicket(user, "APP", { title: "Big thing", type: "EPIC" });
    await createTicket(user, "APP", { title: "Slow", type: "BUG", status: "DOING", priority: "HIGH", parent: 1, labels: ["ui", "db"], description: "## Steps\n- [ ] a", dueDate: "2026-12-30" });
    await createTicket(user, "APP", { title: "Gone" });
    await deleteTicket(user, await exactTicket(3, "APP"));
    await addTicketNote(user, await exactTicket(2, "APP"), "Tried it", { kind: "OWNER" });
    await testDb.ticket.updateMany({ where: { number: 2 }, data: { leftOff: "The index" } });
    await testDb.ticket.updateMany({ data: { createdAt: new Date("2026-12-01T00:00:00Z") } });
    await testDb.ticketActivity.updateMany({ where: { kind: "NOTE" }, data: { createdAt: new Date("2026-12-02T00:00:00Z") } });
    const { id } = await exactTicket(2, "APP");
    await testDb.ticketActivity.create({ data: { ticketId: id, actor: "GITHUB", actorName: "bo", kind: "NOTE", text: "Same", createdAt: new Date("2026-12-03T00:00:00Z") } });
    expect(await exportProject(user, { key: "APP", id: project.id })).toBe(`# App (APP)

What it is

Repository: https://github.com/me/app

## APP-1: Big thing

- Status: Backlog
- Type: Epic
- Created: 2026-12-01

### Sub-tickets

- [ ] APP-2 Slow

## APP-2: Slow

- Status: Doing
- Type: Bug
- Priority: High
- Epic or parent: APP-1
- Labels: ui, db
- Due date: 2026-12-30
- Created: 2026-12-01

Where I left off: The index

## Steps
- [ ] a

### Notes

Note, 2026-12-02

Tried it

Comment by bo, 2026-12-03

Same
`);
    await expect(exportProject((await makeUser()).id, { key: "APP", id: project.id })).rejects.toThrow("Project not found");
    await expect(exportProject(user, { key: "APP", id: "another" })).rejects.toThrow("Project not found");
  });
});
