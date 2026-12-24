import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

async function makeProject(key = "FERN", userId?: string) {
  const owner = userId ?? (await makeUser()).id;
  return testDb.project.create({ data: { userId: owner, key, name: "Fern", color: "violet" } });
}

type Project = Awaited<ReturnType<typeof makeProject>>;
const ticketData = (project: Project, number = 1) =>
  ({ userId: project.userId, projectId: project.id, number, title: "Ticket", position: 0 });

describe("projects: database constraints", () => {
  it("rejects keys that are not 2 to 5 capital letters, and NEW", async () => {
    const { id: userId } = await makeUser();
    for (const key of ["A", "ABCDEF", "ab", "A1", "NEW"]) {
      await expect(makeProject(key, userId)).rejects.toThrow(/Project_key_check/);
    }
    for (const key of ["AB", "ABCDE"]) expect((await makeProject(key, userId)).key).toBe(key);
  });

  it("starts numbering at 1 and rejects nextNumber 0", async () => {
    const project = await makeProject();
    expect(project.nextNumber).toBe(1);
    await expect(testDb.project.update({ where: { id: project.id }, data: { nextNumber: 0 } }))
      .rejects.toThrow(/Project_nextNumber_check/);
  });

  it("rejects a 0 or 41 character name and a 501 character description", async () => {
    const { id } = await makeProject();
    for (const name of ["", "x".repeat(41)]) {
      await expect(testDb.project.update({ where: { id }, data: { name } })).rejects.toThrow(/Project_name_check/);
    }
    await expect(testDb.project.update({ where: { id }, data: { description: "x".repeat(501) } }))
      .rejects.toThrow(/Project_description_check/);
    await testDb.project.update({ where: { id }, data: { name: "x".repeat(40), description: "x".repeat(500) } });
  });

  it("rejects a repeated key for one person but allows it for another", async () => {
    const { userId } = await makeProject("AB");
    await expect(makeProject("AB", userId)).rejects.toThrow(/userId.*key/);
    await makeProject("AB");
  });
});

describe("tickets: database constraints", () => {
  it("fills in the defaults", async () => {
    const ticket = await testDb.ticket.create({ data: ticketData(await makeProject()) });
    expect(ticket).toMatchObject({
      description: "", status: "BACKLOG", type: "IDEA", priority: null, leftOff: "",
      showOnToday: false, doneAt: null, revision: 1, deletedAt: null, labels: [],
    });
  });

  it("rejects a repeated number in one project but allows it in another", async () => {
    const project = await makeProject("AB");
    await testDb.ticket.create({ data: ticketData(project) });
    await expect(testDb.ticket.create({ data: ticketData(project) })).rejects.toThrow(/projectId.*number/);
    await testDb.ticket.create({ data: ticketData(await makeProject("CD", project.userId)) });
    expect(await testDb.ticket.count()).toBe(2);
  });

  it("ties doneAt to DONE", async () => {
    const project = await makeProject();
    for (const data of [{ status: "DONE" as const }, { status: "BACKLOG" as const, doneAt: new Date() }]) {
      await expect(testDb.ticket.create({ data: { ...ticketData(project), ...data } }))
        .rejects.toThrow(/Ticket_done_check/);
    }
    await testDb.ticket.create({ data: { ...ticketData(project), status: "DONE", doneAt: new Date() } });
  });

  it("rejects a ticket that blocks itself", async () => {
    const { id } = await testDb.ticket.create({ data: ticketData(await makeProject()) });
    await expect(testDb.ticket.update({ where: { id }, data: { blockedById: id } }))
      .rejects.toThrow(/Ticket_blocked_check/);
  });

  it("rejects a 0 or 201 character title and a 20,001 character description", async () => {
    const project = await makeProject();
    const data = ticketData(project);
    for (const title of ["", "x".repeat(201)]) {
      await expect(testDb.ticket.create({ data: { ...data, title } })).rejects.toThrow(/Ticket_title_check/);
    }
    await expect(testDb.ticket.create({ data: { ...data, description: "x".repeat(20_001) } }))
      .rejects.toThrow(/Ticket_description_check/);
    await testDb.ticket.create({ data: { ...data, title: "x".repeat(200), description: "x".repeat(20_000) } });
  });

  it("rejects over-long optional text, an 11th label and revision 0", async () => {
    const data = ticketData(await makeProject());
    const cases = [
      [{ leftOff: "x".repeat(501) }, /Ticket_leftOff_check/],
      [{ branch: "x".repeat(201) }, /Ticket_branch_check/],
      [{ shipsIn: "x".repeat(41) }, /Ticket_shipsIn_check/],
      [{ environment: "x".repeat(121) }, /Ticket_environment_check/],
      [{ labels: Array<string>(11).fill("a") }, /Ticket_labels_check/],
      [{ revision: 0 }, /Ticket_revision_check/],
    ] as const;
    for (const [extra, name] of cases) {
      await expect(testDb.ticket.create({ data: { ...data, ...extra } })).rejects.toThrow(name);
    }
    await testDb.ticket.create({
      data: {
        ...data, leftOff: "x".repeat(500), branch: "x".repeat(200), shipsIn: "x".repeat(40),
        environment: "x".repeat(120), labels: Array<string>(10).fill("a"),
      },
    });
  });

  it("rejects activity text over 1,000 characters", async () => {
    const { id: ticketId } = await testDb.ticket.create({ data: ticketData(await makeProject()) });
    await expect(testDb.ticketActivity.create({ data: { ticketId, actor: "OWNER", text: "x".repeat(1001) } }))
      .rejects.toThrow(/TicketActivity_text_check/);
    await testDb.ticketActivity.create({ data: { ticketId, actor: "ASSISTANT", text: "x".repeat(1000) } });
  });

  it("clears blockedById and pageId when the target row is deleted, and removes tickets and activity with their project", async () => {
    const project = await makeProject();
    const page = await testDb.page.create({ data: { userId: project.userId } });
    const blocker = await testDb.ticket.create({ data: ticketData(project, 1) });
    const { id } = await testDb.ticket.create({
      data: { ...ticketData(project, 2), blockedById: blocker.id, pageId: page.id },
    });
    await testDb.ticketActivity.create({ data: { ticketId: id, actor: "OWNER", text: "Created" } });

    await testDb.ticket.delete({ where: { id: blocker.id } });
    await testDb.page.delete({ where: { id: page.id } });
    expect(await testDb.ticket.findUniqueOrThrow({ where: { id } })).toMatchObject({ blockedById: null, pageId: null });

    await testDb.project.delete({ where: { id: project.id } });
    expect(await testDb.ticket.count()).toBe(0);
    expect(await testDb.ticketActivity.count()).toBe(0);
  });

  it("removes projects, tickets and activity with their user", async () => {
    const project = await makeProject();
    const { id: ticketId } = await testDb.ticket.create({ data: ticketData(project) });
    await testDb.ticketActivity.create({ data: { ticketId, actor: "OWNER", text: "Created" } });
    await testDb.user.delete({ where: { id: project.userId } });
    expect(await testDb.project.count()).toBe(0);
    expect(await testDb.ticket.count()).toBe(0);
    expect(await testDb.ticketActivity.count()).toBe(0);
  });
});
