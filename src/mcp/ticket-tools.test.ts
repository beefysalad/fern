import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import type { McpAuth } from "@/server/api-tokens";
import { createProject, updateProject } from "@/server/projects";
import { createTicket, deleteTicket, getTicket } from "@/server/tickets";
import { allowedTools } from "./server";
import { ticketTools } from "./ticket-tools";

beforeEach(resetDb);

const READS = ["get_ticket", "list_projects", "list_tickets"];
const WRITES = ["add_ticket", "add_ticket_note", "set_ticket_step", "update_ticket"];

type Got = Record<string, unknown> & { ticket: string; activity: { actor: string; actorName: string | null; text: string }[] };

const call = (auth: McpAuth, name: string, args: unknown = {}) => ticketTools.find((t) => t.name === name)!.run(auth, args);

/** Someone with a token named Laptop and a project FERN holding a ticket for each title. */
async function setup(...titles: string[]) {
  const userId = (await makeUser()).id;
  const { id } = await testDb.apiToken.create({ data: { userId, name: "Laptop", tokenHash: userId, prefix: "fern_x", canWrite: true, areas: ["projects"] } });
  await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
  for (const title of titles) await createTicket(userId, "FERN", { title });
  const auth: McpAuth = { userId, canWrite: true, areas: ["projects"], key: { tokenId: id } };
  const run = (name: string, args: unknown = {}) => call(auth, name, args) as Promise<Got>;
  const names = async (args: unknown = {}) => ((await call(auth, "list_tickets", args)) as Got[]).map((t) => t.ticket);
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

  it("gives the whole ticket with the exact text of each step", async () => {
    const { userId, run } = await setup();
    const description = "- [x] **one**\n- [ ] two\n  lines\n";
    await createTicket(userId, "FERN", { title: "a", description });
    expect(await run("get_ticket", { ticket: " fern-1 " })).toMatchObject({
      ticket: "FERN-1", title: "a", description, revision: 1,
      steps: [{ text: "one", done: true }, { text: "two lines", done: false }], activity: [{ text: "Created" }],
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
      title: "b", description: " as typed ", type: "BUG", status: "NEXT", priority: "HIGH", labels: ["ui"], blockedBy: 1, dueDate: "2026-12-31",
      showOnToday: true,
    };
    expect(await run("add_ticket", { project: "FERN", ...fields })).toMatchObject({ ...fields, ticket: "FERN-2" });
    await updateProject(userId, "FERN", { parked: true });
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
    expect((await run("get_ticket", { ticket: "FERN-1" })).activity.at(-1)).toMatchObject({ actor: "ASSISTANT", actorName: "Laptop", text: "Moved to Doing" });

    const noteAs = async (key: McpAuth["key"]) =>
      ((await call({ ...auth, key }, "add_ticket_note", { ticket: "FERN-1", note: "Hi" })) as Got).activity.at(-1);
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

it("treats another person's project and tickets, and deleted tickets, as missing", async () => {
  const owner = await setup("mine", "deleted");
  await deleteTicket(owner.userId, { key: "FERN", number: 2 });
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
