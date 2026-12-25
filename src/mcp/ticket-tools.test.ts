import { beforeEach, describe, expect, it, vi } from "vitest";
import { exactProject, exactTicket, makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import type { McpAuth } from "@/server/api-tokens";
import { createProject, updateProject } from "@/server/projects";
import { createTicket, deleteTicket, getTicket } from "@/server/tickets";
import { allowedTools } from "./server";
import { ticketTools } from "./ticket-tools";

beforeEach(resetDb);

const READS = ["get_ticket", "list_projects", "list_tickets"];
const WRITES = ["add_ticket", "add_ticket_note", "set_ticket_step", "update_ticket"];

type Got = Record<string, unknown> & { ticket: string; notes: Line[]; history: Line[] };
type Line = { actor: string; actorName: string | null; text: string };

/** Sends the stored ticket's id along with its code, as an assistant that has read it does, unless the test gives one. */
async function call(auth: McpAuth, name: string, args: object = {}) {
  const code = "ticket" in args && name !== "get_ticket" ? String(args.ticket) : null;
  const id = code ? { id: (await exactTicket(Number(code.split("-")[1]))).id } : {};
  return ticketTools.find((t) => t.name === name)!.run(auth, { ...id, ...args });
}

/** Someone with a token named Laptop and a project FERN holding a ticket for each title. */
async function setup(...titles: string[]) {
  const userId = (await makeUser()).id;
  const { id } = await testDb.apiToken.create({ data: { userId, name: "Laptop", tokenHash: userId, prefix: "fern_x", canWrite: true, areas: ["projects"] } });
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  for (const title of titles) await createTicket(userId, "FERN", { title });
  const auth: McpAuth = { userId, canWrite: true, areas: ["projects"], key: { tokenId: id } };
  const run = (name: string, args: object = {}) => call(auth, name, args) as Promise<Got>;
  const names = async (args: object = {}) => ((await call(auth, "list_tickets", args)) as Got[]).map((t) => t.ticket);
  return { userId, auth, run, names, stored: () => getTicket(userId, { key: "FERN", number: 1 }) };
}

describe("ticket tools: who sees them", () => {
  const visible = (canWrite: boolean, areas: McpAuth["areas"]) =>
    allowedTools({ userId: "u", canWrite, areas, key: { tokenId: "t" } }).map((t) => t.name).filter((n) => [...READS, ...WRITES].includes(n)).sort();

  it("needs the projects area, and write access for the ones that write", () => {
    expect(visible(true, ["sleep", "money", "vault", "pages"])).toEqual([]);
    expect(visible(false, ["projects"])).toEqual(READS);
    expect(visible(true, ["projects"])).toEqual([...READS, ...WRITES].sort());
  });

  it("has no tool that deletes, parks or creates a project", () => {
    expect(ticketTools.map((t) => t.name).sort()).toEqual([...READS, ...WRITES].sort());
    expect(ticketTools.filter((t) => /delete|remove|park|create_project/.test(t.name))).toEqual([]);
  });

  it("tells the assistant how to work on a ticket", () => {
    expect(ticketTools.find((t) => t.name === "get_ticket")?.description).toContain(
      "When you start work on a ticket, set it to DOING. Tick steps as you finish them, add the pull request link if there is one, and leave a closing note. Set DONE only when the work is finished; otherwise update leftOff with what is next.",
    );
  });
});

describe("reading tickets", () => {
  it("lists projects, and tickets by project, status, text and limit", async () => {
    const { userId, run, names } = await setup("Undo gets stuck", "b");
    await createProject(userId, { key: "SIDE", name: "Side", color: "#2383e2" });
    await createTicket(userId, "SIDE", { title: "undo too", status: "DOING" });
    expect(await run("list_projects")).toMatchObject([{ key: "FERN", open: 2, parked: false }, { key: "SIDE", doing: 1 }]);
    expect(await names()).toEqual(["SIDE-1", "FERN-2", "FERN-1"]);
    expect(await names({ project: "fern" })).toEqual(["FERN-2", "FERN-1"]);
    expect(await names({ status: "DOING" })).toEqual(["SIDE-1"]);
    expect((await names({ query: "UNDO" })).sort()).toEqual(["FERN-1", "SIDE-1"]);
    expect(await names({ query: "undo", status: "BACKLOG" })).toEqual(["FERN-1"]);
    expect(await names({ query: "undo", project: "SIDE" })).toEqual(["SIDE-1"]);
    expect(await names({ limit: 1 })).toEqual(["SIDE-1"]);
    for (const query of [undefined, "undo"]) await expect(names({ project: "NOPE", query })).rejects.toThrow(/^Project not found$/);
  });

  it("finds a ticket by text and status behind more than 50 newer matches", async () => {
    const { userId, names } = await setup();
    await createTicket(userId, "FERN", { title: "undo", status: "DOING" });
    for (let i = 0; i < 51; i++) await createTicket(userId, "FERN", { title: `undo ${i}` });
    expect(await names({ query: "undo", status: "DOING" })).toEqual(["FERN-1"]);
    expect(await names({ query: "undo", limit: 200 })).toHaveLength(50);
  });

  it("gives the whole ticket with the exact text of each step", async () => {
    const { userId, run } = await setup();
    const description = "- [x] **one**\n- [ ] two\n  lines\n";
    await createTicket(userId, "FERN", { title: "a", description });
    expect(await run("get_ticket", { ticket: " fern-1 " })).toMatchObject({
      ticket: "FERN-1", title: "a", description, revision: 1,
      steps: [{ text: "one", done: true }, { text: "two lines", done: false }], history: [{ text: "Created" }], notes: [], blocks: [], subTickets: [], waitsOn: [],
    });
    expect(await run("set_ticket_step", { ticket: "FERN-1", step: "two lines", done: true }))
      .toMatchObject({ steps: [{ done: true }, { text: "two lines", done: true }] });
    expect(await run("add_ticket", { project: "FERN", title: "no steps" })).toMatchObject({ ticket: "FERN-2", steps: [] });
  });
});

describe("changing tickets", () => {
  it("adds a ticket with any field, and refuses a parked or unknown project", async () => {
    const { userId, run } = await setup("blocker");
    const fields = {
      title: "b", description: " as typed ", type: "BUG", status: "NEXT", priority: "HIGH", labels: ["ui"], blockedBy: [1], dueDate: "2026-12-31",
      showOnToday: true,
    };
    expect(await run("add_ticket", { project: "FERN", ...fields })).toMatchObject({ ...fields, ticket: "FERN-2" });
    await updateProject(userId, await exactProject(), { parked: true });
    await expect(run("add_ticket", { project: "FERN", title: "c" })).rejects.toThrow(/^That project is parked$/);
    await expect(run("add_ticket", { project: "SIDE", title: "c" })).rejects.toThrow(/^Project not found$/);
    expect(await testDb.ticket.count()).toBe(2);
  });

  it("changes several things in one call and gives back the ticket as it now is", async () => {
    const { run, stored } = await setup("a");
    const got = await run("update_ticket", {
      ticket: "FERN-1", title: "b", previousTitle: "a", leftOff: "half", previousLeftOff: "", description: "- [ ] one", revision: 1,
      status: "DOING", type: "CHORE", showOnToday: true, prUrl: "https://github.com/a/b/pull/7", branch: "x",
    });
    const after = { title: "b", leftOff: "half", description: "- [ ] one", revision: 2, status: "DOING", type: "CHORE", showOnToday: true, branch: "x" };
    expect(got).toMatchObject({ ...after, steps: [{ text: "one", done: false }] });
    expect(await stored()).toMatchObject(after);
    expect(await run("update_ticket", { ticket: "FERN-1", branch: null, description: "", revision: 2, leftOff: "", previousLeftOff: "half" }))
      .toMatchObject({ branch: null, description: "", leftOff: "", title: "b", prUrl: "https://github.com/a/b/pull/7" });
  });

  it("sets up an epic with its tickets, and reads them from both ends", async () => {
    const { run } = await setup("other");
    expect(await run("add_ticket", { project: "FERN", title: "Epic", type: "EPIC" })).toMatchObject({ ticket: "FERN-2", color: expect.any(String) });
    const fields = { parent: 2, startDate: "2026-12-26", issueUrl: "https://github.com/a/b/issues/7", relatesTo: [1], priority: "URGENT" };
    expect(await run("add_ticket", { project: "FERN", title: "Part", ...fields })).toMatchObject(fields);
    expect(await run("get_ticket", { ticket: "FERN-2" })).toMatchObject({ subTickets: [{ number: 3, title: "Part", status: "BACKLOG", wontDo: false }] });
    expect(await run("get_ticket", { ticket: "FERN-1" })).toMatchObject({ relatesTo: [3] });
  });

  it("closes a ticket as Won't do, and only a Done one", async () => {
    const { run, stored } = await setup("a");
    const before = await stored();
    await expect(run("update_ticket", { ticket: "FERN-1", wontDo: true, branch: "x" })).rejects.toThrow(/Only a ticket in Done can be Won't do/);
    expect(await stored()).toEqual(before);
    expect(await run("update_ticket", { ticket: "FERN-1", wontDo: true, status: "DONE" })).toMatchObject({ status: "DONE", wontDo: true });
    expect(await run("update_ticket", { ticket: "FERN-1", wontDo: false })).toMatchObject({ status: "DONE", wontDo: false });
  });

  it("changes nothing when one value is stale", async () => {
    const { run, stored } = await setup("a");
    const before = await stored();
    await expect(run("update_ticket", { ticket: "FERN-1", title: "b", previousTitle: "a", description: "x", revision: 7, status: "DONE" }))
      .rejects.toThrow(/^This ticket changed since you read it\. Read it again with get_ticket\.$/);
    expect(await stored()).toEqual(before);
  });

  it("asks for what was read before replacing text, and for something to change", async () => {
    const { run, stored } = await setup("a");
    const before = await stored();
    for (const [args, message] of [
      [{ title: "b" }, /^To change title, send previousTitle with the title you read$/],
      [{ leftOff: "b" }, /^To change leftOff, send previousLeftOff with the text you read$/],
      [{ description: "b", status: "DONE" }, /^To change description, send the revision you read$/],
      [{}, /^Nothing to update$/],
      [{ previousTitle: "a", revision: 1 }, /^Nothing to update$/],
    ] as const) await expect(run("update_ticket", { ticket: "FERN-1", ...args })).rejects.toThrow(message);
    expect(await stored()).toEqual(before);
  });

  it("names the connection in the activity, but only the person's own", async () => {
    const { auth, run } = await setup("a");
    await run("update_ticket", { ticket: "FERN-1", status: "DOING" });
    expect((await run("get_ticket", { ticket: "FERN-1" })).history.at(-1)).toMatchObject({ actor: "ASSISTANT", actorName: "Laptop", text: "Moved to Doing" });

    const noteAs = async (key: McpAuth["key"]) =>
      ((await call({ ...auth, key }, "add_ticket_note", { ticket: "FERN-1", note: "Hi" })) as Got).notes.at(-1);
    const other = await setup();
    const now = new Date();
    await testDb.oauthClient.create({ data: { id: "c", clientId: "c", name: " Codex ", redirectUris: [] } });
    const consent = (id: string, userId: string) => testDb.oauthConsent.create({ data: { id, clientId: "c", userId, scopes: [], createdAt: now, updatedAt: now } });
    await consent("mine", auth.userId);
    await consent("theirs", other.userId);
    expect(await noteAs(other.auth.key)).toMatchObject({ actor: "ASSISTANT", actorName: null, text: "Hi" });
    expect(await noteAs({ grantId: "mine" })).toMatchObject({ actorName: "Codex" });
    expect(await noteAs({ grantId: "theirs" })).toMatchObject({ actorName: null });
    await testDb.oauthClient.update({ where: { id: "c" }, data: { name: "  " } });
    expect(await noteAs({ grantId: "mine" })).toMatchObject({ actorName: null });
  });
});

describe("the page a ticket links to", () => {
  const NEEDS_PAGES = /^Linking a page needs the Pages permission$/;
  const PAGE_KEYS = ["page", "pageId"];

  async function linked() {
    const { userId, auth } = await setup("a");
    const page = await testDb.page.create({ data: { userId, title: "Private notes" } });
    await testDb.ticket.updateMany({ data: { pageId: page.id } });
    return { auth, page };
  }
  const reads: [string, object][] = [["get_ticket", { ticket: "FERN-1" }], ["list_tickets", {}], ["list_tickets", { query: "a" }], ["list_projects", {}]];
  const writes: [string, object][] = [
    ["update_ticket", { ticket: "FERN-1", description: "- [ ] one", revision: 1 }],
    ["set_ticket_step", { ticket: "FERN-1", step: "one", done: true }],
    ["add_ticket_note", { ticket: "FERN-1", note: "Hi" }],
  ];

  it.each([false, true])("is left out of every reply without the Pages permission (write access: %s)", async (canWrite) => {
    const { auth, page } = await linked();
    const narrow: McpAuth = { ...auth, canWrite, areas: ["projects"] };
    const calls = canWrite ? [...reads, ...writes, ["add_ticket", { project: "FERN", title: "b", pageId: null }] as [string, object]] : reads;
    expect([...new Set(calls.map(([name]) => name))].sort()).toEqual(allowedTools(narrow).filter((t) => t.area === "projects").map((t) => t.name).sort());
    for (const [name, args] of calls) {
      const reply = await call(narrow, name, args);
      const text = JSON.stringify(reply);
      for (const secret of [page.id, page.title, ...PAGE_KEYS.map((key) => `"${key}":`)]) expect(text, name).not.toContain(secret);
    }
  });

  it.each([false, true])("is in the replies with the Pages permission (write access: %s)", async (canWrite) => {
    const { auth, page } = await linked();
    const wide: McpAuth = { ...auth, canWrite, areas: ["projects", "pages"] };
    for (const [name, args] of [...reads.slice(0, 3), ...(canWrite ? writes : [])]) {
      const reply = await call(wide, name, args);
      expect(Array.isArray(reply) ? reply[0] : reply, name).toMatchObject({ pageId: page.id });
      if (!Array.isArray(reply)) expect(reply, name).toMatchObject({ page: { id: page.id, title: "Private notes", trashed: false } });
    }
    if (canWrite) {
      expect(await call(wide, "add_ticket", { project: "FERN", title: "b", pageId: page.id })).toMatchObject({ page: { title: "Private notes" } });
      expect(await call(wide, "update_ticket", { ticket: "FERN-1", pageId: null })).toMatchObject({ page: null, pageId: null });
    }
  });

  it("cannot be set without the Pages permission, whether or not the page exists, but can be cleared", async () => {
    const { auth, page } = await linked();
    const narrow: McpAuth = { ...auth, areas: ["projects"] };
    for (const pageId of [page.id, "missing"]) {
      await expect(call(narrow, "add_ticket", { project: "FERN", title: "b", pageId })).rejects.toThrow(NEEDS_PAGES);
      await expect(call(narrow, "update_ticket", { ticket: "FERN-1", status: "DONE", pageId })).rejects.toThrow(NEEDS_PAGES);
    }
    expect(await testDb.ticket.findMany()).toMatchObject([{ number: 1, status: "BACKLOG", pageId: page.id }]);
    await call(narrow, "update_ticket", { ticket: "FERN-1", pageId: null });
    expect(await testDb.ticket.findFirstOrThrow()).toMatchObject({ pageId: null });
  });
});

it("treats another person's project and tickets, and deleted tickets, as missing", async () => {
  const owner = await setup("mine", "deleted");
  await deleteTicket(owner.userId, await exactTicket(2));
  const other: McpAuth = { ...owner.auth, userId: (await makeUser()).id };
  const rows = () => testDb.ticket.findMany({ orderBy: { number: "asc" } });
  const before = await rows();
  for (const [name, args] of [
    ["get_ticket", {}], ["update_ticket", { status: "DONE" }], ["set_ticket_step", { step: "x", done: true }], ["add_ticket_note", { note: "x" }],
  ] as const) {
    await expect(call(other, name, { ticket: "FERN-1", ...args }), name).rejects.toThrow(/^Ticket not found$/);
    await expect(call(owner.auth, name, { ticket: "FERN-2", ...args }), name).rejects.toThrow(/^Ticket not found$/);
  }
  await expect(call(other, "add_ticket", { project: "FERN", title: "x" })).rejects.toThrow(/^Project not found$/);
  await expect(call(other, "list_tickets", { project: "FERN" })).rejects.toThrow(/^Project not found$/);
  expect(await call(other, "list_projects")).toEqual([]);
  expect(await call(other, "list_tickets", { query: "mine" })).toEqual([]);
  expect(await rows()).toEqual(before);
});

describe("an assistant that read a ticket before its project was deleted and made again", () => {
  const changes: [string, object][] = [
    ["update_ticket", { description: "old work", revision: 1 }], ["update_ticket", { status: "DONE" }],
    ["set_ticket_step", { step: "one", done: true }], ["add_ticket_note", { note: "Done" }],
  ];

  it.each(changes)("cannot change the new ticket with that code: %s %j", async (name, args) => {
    const { userId, auth, run } = await setup();
    await createTicket(userId, "FERN", { title: "a", description: "- [ ] one" });
    const { id } = await run("get_ticket", { ticket: "FERN-1" });
    await testDb.project.deleteMany();
    await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
    await createTicket(userId, "FERN", { title: "new", description: "- [ ] one" });
    const before = [await testDb.ticket.findMany(), await testDb.ticketActivity.count()];
    await expect(call(auth, name, { ticket: "FERN-1", id, ...args })).rejects.toThrow(/^Ticket not found$/);
    expect([await testDb.ticket.findMany(), await testDb.ticketActivity.count()]).toEqual(before);
  });

  it.each(changes)("is asked for the id when it leaves it out: %s %j", async (name, args) => {
    const { auth } = await setup("a");
    await expect(call(auth, name, { ticket: "FERN-1", id: undefined, ...args })).rejects.toThrow(/Send the ticket's id from get_ticket or list_tickets/);
  });
});

it("adds nothing to a project that was parked just before the ticket is stored", async () => {
  const { run } = await setup();
  const real = testDb.$transaction.bind(testDb) as (work: unknown) => Promise<unknown>;
  vi.spyOn(testDb, "$transaction").mockImplementationOnce((async (work: unknown) => {
    await testDb.project.updateMany({ data: { parkedAt: new Date() } });
    return real(work);
  }) as never);
  await expect(run("add_ticket", { project: "FERN", title: "late" })).rejects.toThrow(/^That project is parked$/);
  expect(await testDb.ticket.count()).toBe(0);
});
