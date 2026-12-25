import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exactTicket, makeUser, resetDb, testDb } from "@/test/db";
import { fakeGithub, issue, setGithubEnv, TOKEN, tokens } from "@/test/fake-github";
import { finishConnect } from "./github";
import { importIssues, listIssues, listRepos, undoImport, type ImportInput } from "./github-import";
import { createProject } from "./projects";
import { addTicketNote, deleteTicketNote } from "./ticket-notes";
import { createTicket, findTickets, getTicket, listTickets, moveTicket, patchTicket } from "./tickets";

let user: string;
let into: { key: string; id: string };
const COLOR = "#2383e2";
const choice = (number: number, over = {}) => ({ number, status: "BACKLOG" as const, wontDo: false, type: "FEATURE" as const, priority: null, labels: [], ...over });
const input = (over: Partial<ImportInput> = {}): ImportInput => ({ repo: "me/app", comments: true, keepPrefix: false, into, issues: [choice(1)], ...over });
/** GitHub with these issues, and the comments of some of them. */
const github = (issues: ReturnType<typeof issue>[], comments: Record<number, unknown[]> = {}) => fakeGithub({
  ...Object.fromEntries(issues.map((i) => [`GET /repos/me/app/issues/${i.number}`, { body: i }])),
  ...Object.fromEntries(Object.entries(comments).map(([n, list]) => [`GET /repos/me/app/issues/${n}/comments`, { body: list }])),
});
const comment = (body: string, login = "bo", type = "User") => ({ body, created_at: "2026-10-02T09:00:00Z", user: { login, type } });

beforeEach(async () => {
  await resetDb();
  setGithubEnv();
  user = (await makeUser()).id;
  const project = await createProject(user, { key: "APP", name: "App", color: COLOR });
  into = { key: project.key, id: project.id };
  fakeGithub({ [TOKEN]: tokens("one"), "GET /user": { body: { login: "ana" } } });
  await finishConnect(user, "code", "verifier");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
afterAll(() => testDb.$disconnect());

describe("choosing", () => {
  it("lists the repositories of every installation, without those that have no issues", async () => {
    const repo = (full_name: string, pushed_at: string, over = {}) => ({ full_name, private: true, pushed_at, ...over });
    fakeGithub({
      "GET /user/installations": { body: { installations: [{ id: 1 }, { id: 2, suspended_at: null }, { id: 3, suspended_at: "2026-01-01T00:00:00Z" }] } },
      "GET /user/installations/1/repositories": { body: { repositories: [repo("me/old", "2025-01-01"), repo("me/none", "2026-01-01", { has_issues: false })] } },
      "GET /user/installations/2/repositories": { body: { repositories: [repo("team/app", "2026-02-01", { archived: true })] } },
    });
    expect(await listRepos(user)).toEqual([{ name: "team/app", private: true, archived: true }, { name: "me/old", private: true, archived: false }]);
  });
  it("lists issues without pull requests, and marks what cannot come over", async () => {
    fakeGithub({ "GET /repos/me/app/issues?state=all": { body: [
      issue(3, { pull_request: {} }), issue(2, { state: "closed", state_reason: "not_planned", labels: [{ name: "bug" }, "ui"] }), issue(1, { body: "x".repeat(20_001) }),
    ] } });
    const { issues, more } = await listIssues(user, "me/app");
    expect(more).toBe(false);
    expect(issues).toMatchObject([{ number: 2, closed: true, notDone: true, labels: ["bug", "ui"], tooLong: false }, { number: 1, closed: false, tooLong: true }]);
  });
  it("refuses a repository name that is a path", async () => {
    await expect(listIssues(user, "../user")).rejects.toThrow("That is not a repository");
  });
  it("treats an answer it cannot read as GitHub's trouble", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeGithub({ "GET /repos/me/app/issues?state=all": { body: [{ odd: true }] } });
    await expect(listIssues(user, "me/app")).rejects.toThrow("GitHub is not answering");
  });
});

describe("importing", () => {
  it("brings over text, choices, dates and comments, the oldest issue first", async () => {
    github([
      issue(7, { title: "fix: Slow", body: "a\r\n- [ ] b", comments: 3 }),
      issue(3, { state: "closed", closed_at: "2026-11-05T10:00:00Z" }),
    ], { 7: [comment("Same here"), comment("Deployed", "vercel[bot]", "Bot"), comment("x".repeat(10_500))] });
    const result = await importIssues(user, input({ issues: [choice(7, { type: "BUG", priority: "HIGH", labels: ["ui"] }), choice(3, { status: "DONE", wontDo: true })] }));
    expect(result).toMatchObject({ key: "APP", skipped: 0, shortened: 0, cutComments: 0, tickets: [{ number: 1, title: "Issue 3" }, { number: 2, title: "Slow" }] });
    const [closed, open] = await Promise.all([1, 2].map((number) => getTicket(user, { key: "APP", number })));
    expect(closed).toMatchObject({ status: "DONE", wontDo: true, doneAt: "2026-11-05T10:00:00.000Z", notes: [] });
    expect(open).toMatchObject({
      type: "BUG", priority: "HIGH", labels: ["ui"], description: "a\n- [ ] b", issueUrl: "https://github.com/me/app/issues/7", showOnToday: false,
      createdAt: "2026-10-01T08:00:00.000Z", history: [{ actor: "OWNER", text: "Imported from GitHub" }],
    });
    expect(open.notes.map((n) => [n.actor, n.actorName, n.createdAt.slice(0, 10), n.text.length])).toEqual([["GITHUB", "bo", "2026-10-02", 9], ["GITHUB", "bo", "2026-10-02", 10_000], ["GITHUB", "bo", "2026-10-02", 500]]);
    await expect(deleteTicketNote(user, await exactTicket(2, "APP"), open.notes[0].id, open.notes[0].text)).rejects.toThrow("That note cannot be changed");
  });
  it("puts them above what is there, the newest on top, and goes on counting after", async () => {
    await createTicket(user, "APP", { title: "Mine" });
    github([issue(1), issue(2)]);
    await importIssues(user, input({ issues: [choice(2), choice(1)] }));
    expect((await listTickets(user, "APP")).map((t) => t.title)).toEqual(["Issue 2", "Issue 1", "Mine"]);
    expect((await createTicket(user, "APP", { title: "Next" })).number).toBe(4);
  });
  it("leaves out comments when asked, without reading them", async () => {
    const seen = github([issue(1, { comments: 4 })]);
    await importIssues(user, input({ comments: false }));
    expect(seen.map((s) => s.path)).toEqual(["/repos/me/app/issues/1"]);
  });
  it("makes one ticket when the same import is sent twice at once, and none the next time", async () => {
    github([issue(1), issue(2)]);
    const both = await Promise.all([1, 2].map(() => importIssues(user, input({ issues: [choice(1), choice(2)] }))));
    expect(both.map((r) => r.tickets.length).sort()).toEqual([0, 2]);
    expect(both.map((r) => r.skipped).sort()).toEqual([0, 2]);
    expect(await testDb.ticket.count()).toBe(2);
  });
  it("knows an issue that was linked by hand, in any case", async () => {
    await createTicket(user, "APP", { title: "Mine", issueUrl: "https://github.com/Me/App/issues/1" });
    github([issue(1)]);
    expect(await importIssues(user, input())).toMatchObject({ skipped: 1, tickets: [] });
  });
  it("imports nothing when one of them cannot be read, and leaves no new project behind", async () => {
    github([issue(1)]);
    const create = { key: "NEWP", name: "New", color: COLOR };
    await expect(importIssues(user, input({ into: { create }, issues: [choice(1), choice(2)] }))).rejects.toThrow("Fern cannot read that");
    github([issue(1), issue(2, { pull_request: {} })]);
    await expect(importIssues(user, input({ issues: [choice(1), choice(2)] }))).rejects.toThrow("#2 is no longer an issue");
    github([issue(1, { html_url: "https://github.com/me/other/issues/1" })]);
    await expect(importIssues(user, input())).rejects.toThrow("#1 is no longer an issue");
    expect([await testDb.ticket.count(), await testDb.project.count()]).toEqual([0, 1]);
  });
  it("makes the project together with its tickets, with the repository linked", async () => {
    github([issue(1)]);
    await importIssues(user, input({ into: { create: { key: "NEWP", name: "New", color: COLOR } } }));
    expect(await testDb.project.findFirst({ where: { key: "NEWP" } })).toMatchObject({ userId: user, repoUrl: "https://github.com/me/app", nextNumber: 2 });
    github([issue(1)]);
    await expect(importIssues(user, input({ into: { create: { key: "NEWP", name: "New", color: COLOR } } }))).rejects.toThrow("already use that short code");
  });
  it("keeps a repository link the project has", async () => {
    await testDb.project.update({ where: { id: into.id }, data: { repoUrl: "https://github.com/me/main" } });
    github([issue(1)]);
    await importIssues(user, input());
    expect(await testDb.project.findUnique({ where: { id: into.id } })).toMatchObject({ repoUrl: "https://github.com/me/main" });
  });
  it("does not write in another person's project, or read GitHub for it", async () => {
    const other = (await makeUser()).id;
    const theirs = await createProject(other, { key: "THEY", name: "Theirs", color: COLOR });
    const seen = github([issue(1)]);
    await expect(importIssues(user, input({ into: { key: "THEY", id: theirs.id } }))).rejects.toThrow("Project not found");
    expect(seen).toEqual([]);
  });
  it.each([
    [{ issues: [] }, "Pick an issue first"], [{ issues: [choice(1), choice(1)] }, "twice"], [{ issues: Array.from({ length: 101 }, (_, i) => choice(i + 1)) }, "At most 100"],
    [{ issues: [choice(1, { type: "EPIC" })] }, "epic"], [{ issues: [choice(1, { wontDo: true })] }, "Won't do"], [{ repo: "me/app/../x" }, "not a repository"],
  ])("refuses %#", async (over, message) => {
    await expect(importIssues(user, input(over as Partial<ImportInput>))).rejects.toThrow(message);
  });
  it("shortens a long title, and says so", async () => {
    github([issue(1, { title: "t".repeat(256) })]);
    expect(await importIssues(user, input())).toMatchObject({ shortened: 1, tickets: [{ title: `${"t".repeat(199)}…` }] });
  });
  it("says how many labels had no room, without those of skipped issues", async () => {
    github([issue(1, { labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }), issue(2, { labels: ["bug", "x".repeat(31), "ui"] })]);
    expect(await importIssues(user, input({ issues: [choice(1), choice(2)] }))).toMatchObject({ droppedLabels: 2 });
    expect(await importIssues(user, input({ issues: [choice(1), choice(2)] }))).toMatchObject({ droppedLabels: 0, skipped: 2 });
  });
  it("is found by its issue number", async () => {
    github([issue(185)]);
    await importIssues(user, input({ issues: [choice(185)] }));
    expect((await findTickets(user, "#185")).map((t) => t.number)).toEqual([1]);
  });
  it("brings over a hundred in one go", async () => {
    const all = Array.from({ length: 100 }, (_, i) => issue(i + 1));
    github(all);
    expect((await importIssues(user, input({ issues: all.map((i) => choice(i.number)) }))).tickets).toHaveLength(100);
  });
});

describe("undo", () => {
  it("takes back what was not touched since, and lets it be imported again", async () => {
    github(Array.from({ length: 6 }, (_, i) => issue(i + 1)));
    const { tickets, at } = await importIssues(user, input({ issues: [1, 2, 3, 4, 5, 6].map((n) => choice(n)) }));
    const names = tickets.map(({ id, number }) => ({ id, number }));
    const ref = (number: number) => exactTicket(number, "APP");
    await patchTicket(user, await ref(1), { priority: "LOW" });
    await addTicketNote(user, await ref(2), "Mine", { kind: "OWNER" });
    await moveTicket(user, await ref(3), { status: "NEXT" });
    await patchTicket(user, await ref(4), { blockedBy: [5] });
    expect(await undoImport(user, "APP", names, at)).toEqual({ removed: 1, kept: 5 });
    expect((await listTickets(user, "APP")).map((t) => t.number).sort()).toEqual([1, 2, 3, 4, 5]);
    expect((await importIssues(user, input({ issues: [choice(5), choice(6)] })))).toMatchObject({ skipped: 1, tickets: [{ number: 7 }] });
  });
  it("only reaches this person's tickets of that import", async () => {
    github([issue(1)]);
    const { tickets: [{ id, number }], at } = await importIssues(user, input());
    const mine = await createTicket(user, "APP", { title: "Mine" });
    expect(await undoImport(user, "APP", [{ id: mine.id, number: mine.number }], at)).toEqual({ removed: 0, kept: 1 });
    const other = (await makeUser()).id;
    await createProject(other, { key: "APP", name: "Theirs", color: COLOR });
    expect(await undoImport(other, "APP", [{ id, number }], at)).toEqual({ removed: 0, kept: 1 });
    expect(await testDb.ticket.count({ where: { deletedAt: null } })).toBe(2);
  });
});
