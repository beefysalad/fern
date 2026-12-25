import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { ProjectView, TicketCard, TicketDetail } from "@/lib/fern/tickets";

vi.mock("@/app/actions/tickets", () => ({
  fetchTickets: vi.fn(), fetchTicket: vi.fn(), addTicket: vi.fn(), relocateTicket: vi.fn(), editTicket: vi.fn(), saveTicketDescription: vi.fn(),
  saveTicketShortText: vi.fn(), removeTicket: vi.fn(), bringBackTicket: vi.fn(), addNote: vi.fn(), editNote: vi.fn(), removeNote: vi.fn(),
  editTickets: vi.fn(), removeTickets: vi.fn(), bringBackTickets: vi.fn(),
}));
vi.mock("@/app/actions/projects", () => ({ fetchProjects: vi.fn(), addProject: vi.fn(), editProject: vi.fn(), removeProject: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));

import * as projectActions from "@/app/actions/projects";
import * as actions from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { ticketDraftsFingerprint, writeCopy } from "@/lib/fern/ticket-drafts";
import { createProjectActions, projectsQuery } from "./projects";
import { createTicketActions, ticketQuery, ticketsQuery } from "./tickets";

const server = vi.mocked(actions);
const projects = vi.mocked(projectActions);

const card = (number: number, over: Partial<TicketCard> = {}): TicketCard => ({
  id: `t${number}`, key: "FERN", number, title: `Ticket ${number}`, status: "BACKLOG", type: "IDEA", leftOff: "", priority: null, prUrl: null, branch: null,
  dueDate: null, size: null, labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, showOnToday: false, doneAt: null,
  createdAt: "2026-12-24T00:00:00.000Z", steps: null, waitsOn: [], noteCount: 0, updatedAt: "2026-12-24T00:00:00.000Z", wontDo: false, color: null, ...over,
});
const detail = (number: number, over: Partial<TicketDetail> = {}): TicketDetail =>
  ({ ...card(number), description: "", revision: 1, page: null, updatedAt: "2026-12-24T00:00:00.000Z", notes: [], history: [], blocks: [], subTickets: [], ...over });
const project = (key: string, over: Partial<ProjectView> = {}): ProjectView => ({
  id: key, key, name: key, color: "#7a2fc2", description: null, repoUrl: null, parked: false, open: 0, doing: 0, done: 0, total: 0, current: null,
    next: 0, backlog: 0, overdue: 0, blocked: 0, nextDue: null, focus: [], due: [], today: "2026-12-25", lastActivity: "2026-12-24T00:00:00.000Z", ...over,
});
const ref = (number: number) => ({ key: "FERN", number, id: `t${number}` });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let nextUser = 0;
const cleanups: (() => void)[] = [];
beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

/** A board and an open ticket page, with a server whose stored tickets the test can change. */
function setup(cards: TicketCard[], open: TicketDetail | null = null) {
  const userId = `u${++nextUser}`;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const stored = { cards, open };
  server.fetchTickets.mockImplementation(async () => ({ ok: true, tickets: stored.cards }));
  server.fetchTicket.mockImplementation(async () => (stored.open ? { ok: true, ticket: stored.open } : { ok: false, rejected: "missing" }));
  client.setQueryData(qk.tickets(userId, "FERN"), cards);
  if (open) client.setQueryData(qk.ticket(userId, "FERN", open.number), open);
  const watch = () => {
    const stop = [new QueryObserver(client, { ...ticketsQuery(userId, "FERN"), refetchOnMount: false }).subscribe(() => {})];
    if (open) stop.push(new QueryObserver(client, { ...ticketQuery(userId, ref(open.number)), refetchOnMount: false }).subscribe(() => {}));
    cleanups.push(() => { stop.forEach((s) => s()); client.clear(); });
  };
  watch();
  const toast = vi.fn<(message: string, undo?: () => void) => void>();
  const list = () => client.getQueryData<TicketCard[] | null>(qk.tickets(userId, "FERN"));
  return {
    userId, client, stored, toast, list, t: createTicketActions(client, userId, toast),
    ids: () => (list() ?? []).map((c) => c.id),
    find: (number: number) => list()?.find((c) => c.number === number),
    one: () => client.getQueryData<TicketDetail | null>(qk.ticket(userId, "FERN", open!.number)),
    messages: () => toast.mock.calls.map(([message]) => message),
    undo: () => toast.mock.lastCall![1]!(),
  };
}

describe("moving tickets", () => {
  it("shows a move at once, and a failed one restores the old order and says so", async () => {
    const answer = deferred<never>();
    server.relocateTicket.mockReturnValue(answer.promise);
    const { t, ids, find, messages } = setup([card(1), card(2), card(3), card(4, { status: "DOING" })]);
    const moved = t.move(ref(3), { status: "BACKLOG", place: { before: "t1" } });
    await tick();
    expect(ids()).toEqual(["t3", "t1", "t2", "t4"]);
    answer.reject(new Error("offline"));
    expect(await moved).toBe(false);
    expect(ids()).toEqual(["t1", "t2", "t3", "t4"]);
    expect(find(3)?.status).toBe("BACKLOG");
    expect(messages().at(-1)).toBe("Could not move the ticket. Please try again.");
  });

  it("sends and settles two quick moves in the order they were made", async () => {
    const first = deferred<{ ok: true; ticket: TicketCard }>();
    const { t, client, stored, ids } = setup([card(1), card(2), card(3)]);
    server.relocateTicket.mockImplementationOnce(() => first.promise).mockImplementation(async (r) => ({ ok: true, ticket: card(r.number) }));
    // Stopping a read holds up the first move before it can show anything; the second must not overtake it.
    vi.spyOn(client, "cancelQueries").mockImplementationOnce(tick as () => Promise<void>);
    const moves = [t.move(ref(3), { status: "BACKLOG", place: { before: "t1" } }), t.move(ref(2), { status: "BACKLOG", place: { before: "t1" } })];
    await tick();
    await tick();
    expect(ids()).toEqual(["t3", "t2", "t1"]);
    expect(server.relocateTicket.mock.calls.map(([r]) => r.number)).toEqual([3]);
    stored.cards = [card(3), card(2), card(1)];
    first.resolve({ ok: true, ticket: card(3) });
    expect(await Promise.all(moves)).toEqual([true, true]);
    expect(server.relocateTicket.mock.calls.map(([r]) => r.number)).toEqual([3, 2]);
    expect(ids()).toEqual(["t3", "t2", "t1"]);
  });

  it("keeps the second move when the first one fails", async () => {
    const first = deferred<never>();
    const second = deferred<{ ok: true; ticket: TicketCard }>();
    server.relocateTicket.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { t, ids, stored } = setup([card(1), card(2), card(3)]);
    const moves = [t.move(ref(3), { status: "BACKLOG", place: "top" }), t.move(ref(2), { status: "BACKLOG", place: { after: "t3" } })];
    await tick();
    expect(ids()).toEqual(["t3", "t2", "t1"]);
    first.reject(new Error("offline"));
    await tick();
    stored.cards = [card(1), card(3), card(2)];
    second.resolve({ ok: true, ticket: card(2) });
    expect(await Promise.all(moves)).toEqual([false, true]);
    expect(ids()).toEqual(["t1", "t3", "t2"]);
  });

  it("does not read the board again until every write is settled, then reads projects too", async () => {
    const answers = [deferred<{ ok: true; ticket: TicketCard }>(), deferred<{ ok: true; ticket: TicketCard }>()];
    answers.forEach((a) => server.relocateTicket.mockReturnValueOnce(a.promise));
    const { t, client, userId } = setup([card(1), card(2)]);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const moves = [t.move(ref(1), { status: "DOING" }), t.move(ref(2), { status: "DOING" })];
    await tick();
    answers[0].resolve({ ok: true, ticket: card(1, { status: "DOING" }) });
    await moves[0];
    await tick();
    expect(server.fetchTickets).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    answers[1].resolve({ ok: true, ticket: card(2, { status: "DOING" }) });
    await moves[1];
    await tick();
    expect(server.fetchTickets).toHaveBeenCalledTimes(1);
    expect(invalidate.mock.calls.map(([f]) => f?.queryKey)).toContainEqual(qk.projects(userId));
  });

  it("sends nothing for a move that changes nothing", async () => {
    const { t, toast } = setup([card(1), card(2), card(3, { status: "DONE", doneAt: "x" }), card(4, { status: "DONE", doneAt: "y" })]);
    expect(await t.move(ref(1), { status: "BACKLOG" })).toBe(true);
    expect(await t.move(ref(2), { status: "BACKLOG", place: { after: "t1" } })).toBe(true);
    expect(await t.move(ref(4), { status: "DONE", place: "top" })).toBe(true);
    expect(server.relocateTicket).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("shows the server's reason, and says when the ticket is gone", async () => {
    const { t, messages } = setup([card(1)]);
    server.relocateTicket.mockResolvedValueOnce({ ok: false, rejected: "invalid", message: "Some reason" }).mockResolvedValueOnce({ ok: false, rejected: "missing" });
    expect(await t.move(ref(1), { status: "NEXT" })).toBe(false);
    expect(messages().at(-1)).toBe("Some reason");
    expect(await t.move(ref(1), { status: "NEXT" })).toBe(false);
    expect(messages().at(-1)).toBe("That ticket is no longer there");
  });

  it("changes the open ticket too, and keeps its text", async () => {
    const answer = deferred<{ ok: true; ticket: TicketCard }>();
    server.relocateTicket.mockReturnValue(answer.promise);
    const { t, one, stored } = setup([card(1, { showOnToday: true })], detail(1, { description: "long", showOnToday: true }));
    const moved = t.move(ref(1), { status: "DONE" });
    await tick();
    expect(one()).toMatchObject({ status: "DONE", showOnToday: false, description: "long", revision: 1 });
    const done = { status: "DONE", doneAt: "2026-12-24T10:00:00.000Z" } as const;
    stored.open = detail(1, { ...done, description: "long" });
    answer.resolve({ ok: true, ticket: card(1, done) });
    await moved;
    expect(one()).toMatchObject({ ...done, description: "long" });
  });

  it("sends a move within a column that this tab has not loaded", async () => {
    server.relocateTicket.mockResolvedValue({ ok: true, ticket: card(1) });
    const { t, client, userId } = setup([], detail(1));
    client.removeQueries({ queryKey: qk.tickets(userId, "FERN") });
    expect(await t.move(ref(1), { status: "BACKLOG", place: "top" })).toBe(true);
    expect(server.relocateTicket).toHaveBeenCalledTimes(1);
  });
});

describe("undoing a move", () => {
  const settled = async (work: Promise<unknown>) => { await work; await tick(); };

  it("puts the card back beside its old neighbour, and back on Today when Done took it off", async () => {
    const { t, undo, messages, toast } = setup([card(1), card(2, { showOnToday: true }), card(3)]);
    server.relocateTicket.mockImplementation(async (r, to) => ({ ok: true, ticket: card(r.number, { status: to.status }) }));
    server.editTicket.mockImplementation(async (r) => ({ ok: true, ticket: detail(r.number, { showOnToday: true }) }));
    await settled(t.move(ref(2), { status: "DONE" }));
    expect(messages()).toEqual(["Moved to Done"]);
    const press = toast.mock.lastCall![1]!;
    undo();
    press(); // pressing twice does not run it twice
    await tick();
    await tick();
    expect(server.relocateTicket.mock.calls.slice(1)).toEqual([[ref(2), { status: "BACKLOG", place: { after: "t1" } }]]);
    expect(server.editTicket.mock.calls).toEqual([[ref(2), { showOnToday: true }]]);
    expect(toast.mock.lastCall).toEqual(["Moved back"]);
  });

  it("changes the column and a field as one save, shown at once, and one Undo puts both back", async () => {
    const saved = deferred<{ ok: true; ticket: TicketCard }>();
    const { t, undo, find, messages } = setup([card(1, { priority: "LOW" }), card(2, { status: "DOING", priority: "HIGH" })]);
    server.relocateTicket.mockReturnValueOnce(saved.promise).mockImplementation(async (r, to) => ({ ok: true, ticket: card(r.number, { status: to.status, ...to.fields }) }));
    const done = t.move(ref(1), { status: "DOING", place: { after: "t2" }, fields: { priority: "HIGH" } });
    await tick();
    expect(find(1)).toMatchObject({ status: "DOING", priority: "HIGH" });
    expect(server.relocateTicket.mock.calls).toEqual([[ref(1), { status: "DOING", place: { after: "t2" }, fields: { priority: "HIGH" } }]]);
    saved.resolve({ ok: true, ticket: card(1, { status: "DOING", priority: "HIGH" }) });
    await settled(done);
    undo();
    await tick();
    expect(server.relocateTicket.mock.lastCall).toEqual([ref(1), { status: "BACKLOG", place: "top", fields: { priority: "LOW" } }]);
    expect(server.editTicket).not.toHaveBeenCalled();
    expect(messages()).toEqual(["Moved to Doing", "Moved back"]);
  });

  it("changes only the field in the same column, and puts it back when it was refused", async () => {
    const { t, find, messages } = setup([card(1, { type: "BUG" })]);
    server.relocateTicket.mockResolvedValueOnce({ ok: false, rejected: "invalid", message: "No" });
    expect(await t.move(ref(1), { status: "BACKLOG", fields: { type: "CHORE" } })).toBe(false);
    await tick();
    expect(server.relocateTicket).toHaveBeenCalledTimes(1);
    expect(find(1)).toMatchObject({ type: "BUG" });
    expect(messages().at(-1)).toBe("No");
  });

  it("gives a ticket moved out of Done its earlier finish time back", async () => {
    const doneAt = "2026-12-01T08:30:00.000Z";
    const back = deferred<{ ok: true; ticket: TicketCard }>();
    const { t, undo, find } = setup([card(1, { status: "DONE", doneAt })]);
    server.relocateTicket.mockResolvedValueOnce({ ok: true, ticket: card(1, { status: "NEXT" }) }).mockReturnValueOnce(back.promise);
    await settled(t.move(ref(1), { status: "NEXT" }));
    undo();
    await tick();
    expect(server.relocateTicket.mock.lastCall).toEqual([ref(1), { status: "DONE", place: "top", doneAt }]);
    expect(find(1)).toMatchObject({ status: "DONE", doneAt });
    back.resolve({ ok: true, ticket: card(1, { status: "DONE", doneAt }) });
    await tick();
  });

  it("never sends back a finish time that this browser made up, as its clock may be ahead", async () => {
    const first = deferred<{ ok: true; ticket: TicketCard }>();
    const { t, undo } = setup([card(1, { status: "NEXT" })]);
    server.relocateTicket.mockReturnValueOnce(first.promise).mockImplementation(async (r, to) => ({ ok: true, ticket: card(r.number, { status: to.status }) }));
    const done = t.move(ref(1), { status: "DONE" });
    await tick();
    // Moved out again before the server has said when the ticket was finished.
    const out = t.move(ref(1), { status: "NEXT" });
    first.resolve({ ok: true, ticket: card(1, { status: "DONE", doneAt: "2026-12-24T10:00:00.000Z" }) });
    await settled(Promise.all([done, out]));
    undo();
    await tick();
    expect(server.relocateTicket.mock.lastCall).toEqual([ref(1), { status: "DONE", place: "top" }]);
  });

  it("undoes without the finish time when the server refuses it", async () => {
    const doneAt = "2126-12-01T08:30:00.000Z";
    const { t, undo, find, messages } = setup([card(1, { status: "DONE", doneAt })]);
    server.relocateTicket
      .mockResolvedValueOnce({ ok: true, ticket: card(1, { status: "NEXT" }) })
      .mockResolvedValueOnce({ ok: false, rejected: "invalid", message: "A finish time cannot be in the future" })
      .mockImplementation(async (r, to) => ({ ok: true, ticket: card(r.number, { status: to.status, doneAt: "2026-12-24T10:00:00.000Z" }) }));
    await settled(t.move(ref(1), { status: "NEXT" }));
    undo();
    await tick();
    await tick();
    expect(server.relocateTicket.mock.lastCall).toEqual([ref(1), { status: "DONE", place: "top" }]);
    expect(find(1)).toMatchObject({ status: "DONE" });
    expect(messages().at(-1)).toBe("Moved back");
  });

  it.each([
    ["the one below when the one above has left the column", [card(1, { status: "NEXT" }), card(3)], { before: "t3" }],
    ["the top when both have gone", [card(1, { status: "NEXT" })], "top"],
  ])("uses %s", async (_name, later, place) => {
    const { t, undo, stored } = setup([card(1), card(2), card(3)]);
    server.relocateTicket.mockImplementation(async (r, to) => ({ ok: true, ticket: card(r.number, { status: to.status }) }));
    stored.cards = [card(2, { status: "DOING" }), ...later];
    await settled(t.move(ref(2), { status: "DOING" }));
    undo();
    await tick();
    expect(server.relocateTicket.mock.lastCall).toEqual([ref(2), { status: "BACKLOG", place }]);
    expect(server.editTicket).not.toHaveBeenCalled();
  });

  it("waits for the move, does nothing when it failed, and offers itself again when undoing fails", async () => {
    const answer = deferred<never>();
    server.relocateTicket.mockReturnValueOnce(answer.promise);
    const { t, undo, toast } = setup([card(1), card(2)]);
    const moved = t.move(ref(1), { status: "DOING" });
    undo();
    await tick();
    expect(server.relocateTicket).toHaveBeenCalledTimes(1);
    answer.reject(new Error("offline"));
    await settled(moved);
    expect(server.relocateTicket).toHaveBeenCalledTimes(1);

    server.relocateTicket.mockResolvedValueOnce({ ok: true, ticket: card(1, { status: "DOING" }) }).mockRejectedValueOnce(new Error("offline"));
    await settled(t.move(ref(1), { status: "DOING" }));
    undo();
    await tick();
    expect(toast.mock.lastCall).toEqual(["Could not undo that. Please try again.", expect.any(Function)]);
  });
});

describe("deleting a ticket", () => {
  it("removes it at once, and Undo brings it back to its place", async () => {
    const gone = deferred<{ ok: true }>();
    const back = deferred<{ ok: true; ticket: TicketDetail }>();
    server.removeTicket.mockReturnValue(gone.promise);
    server.bringBackTicket.mockReturnValue(back.promise);
    const { t, ids, one, undo, messages, stored } = setup([card(1), card(2), card(3)], detail(2));
    const removed = t.remove(ref(2));
    await tick();
    expect(ids()).toEqual(["t1", "t3"]);
    expect(messages()).toEqual(["FERN-2 deleted"]);
    stored.cards = [card(1), card(3)];
    stored.open = null;
    undo();
    await tick();
    expect(server.bringBackTicket).not.toHaveBeenCalled(); // the delete has not landed yet
    gone.resolve({ ok: true });
    expect(await removed).toBe(true);
    await tick();
    expect(one()).toBeNull();
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    stored.cards = [card(1), card(2), card(3)];
    stored.open = detail(2);
    back.resolve({ ok: true, ticket: detail(2) });
    await tick();
    await tick();
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    expect(one()).toMatchObject({ id: "t2" });
    expect(messages().at(-1)).toBe("FERN-2 is back");
  });

  it("puts it back when the delete fails", async () => {
    server.removeTicket.mockRejectedValue(new Error("offline"));
    const { t, ids, one, messages } = setup([card(1), card(2), card(3)], detail(2));
    expect(await t.remove(ref(2))).toBe(false);
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    expect(one()).toMatchObject({ id: "t2" });
    expect(messages().at(-1)).toBe("Could not delete the ticket. Please try again.");
  });
});

describe("adding a ticket", () => {
  it("shows the saved ticket on top of its column, also while an earlier move is unfinished, and never a temporary one", async () => {
    const answer = deferred<{ ok: true; ticket: TicketDetail }>();
    const move = deferred<{ ok: true; ticket: TicketCard }>();
    server.addTicket.mockReturnValue(answer.promise);
    server.relocateTicket.mockReturnValue(move.promise);
    const { t, ids, list, stored } = setup([card(1, { status: "DOING" }), card(2), card(3)]);
    const added = t.add({ key: "FERN", id: "p1" }, { title: "New" });
    const moved = t.move(ref(3), { status: "BACKLOG", place: "top" });
    await tick();
    expect(ids()).toEqual(["t1", "t3", "t2"]);
    answer.resolve({ ok: true, ticket: detail(4) });
    expect(await added).toMatchObject({ ok: true, ticket: { id: "t4" } });
    expect(server.addTicket).toHaveBeenCalledExactlyOnceWith({ key: "FERN", id: "p1" }, { title: "New" });
    expect(ids()).toContain("t4");
    expect(list()?.find((c) => c.id === "t4")).not.toHaveProperty("description");
    stored.cards = [card(1, { status: "DOING" }), card(3), card(4), card(2)];
    move.resolve({ ok: true, ticket: card(3) });
    await moved;
    expect(ids()).toEqual(["t1", "t3", "t4", "t2"]);
  });

  it("gives the form the sentence to show", async () => {
    const { t, ids, toast } = setup([card(1)]);
    server.addTicket.mockResolvedValueOnce({ ok: false, rejected: "invalid", message: "A title is needed" }).mockRejectedValueOnce(new Error("secret"));
    expect(await t.add({ key: "FERN", id: "p1" }, { title: "" })).toEqual({ ok: false, message: "A title is needed" });
    expect(await t.add({ key: "FERN", id: "p1" }, { title: "x" })).toEqual({ ok: false, message: "Could not add the ticket. Please try again." });
    expect(ids()).toEqual(["t1"]);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("changing fields", () => {
  it("shows the change on the ticket and its card at once, and takes it back when refused", async () => {
    const answer = deferred<{ ok: false; rejected: "invalid"; message: string }>();
    server.editTicket.mockReturnValue(answer.promise);
    const { t, one, find, messages } = setup([card(1), card(2), card(3, { status: "DONE" })], detail(1, { pageId: "p", page: { id: "p", title: "Notes", trashed: false } }));
    const patched = t.patch(ref(1), { branch: " fix/undo ", blockedBy: [2, 3], pageId: null });
    await tick();
    expect(one()).toMatchObject({ branch: "fix/undo", blockedBy: [2, 3], waitsOn: [2], page: null });
    expect(find(1)).toMatchObject({ branch: "fix/undo", waitsOn: [2] });
    expect(find(1)).not.toHaveProperty("page");
    answer.resolve({ ok: false, rejected: "invalid", message: "That would make the tickets block each other" });
    expect(await patched).toBe(false);
    expect(one()).toMatchObject({ branch: null, blockedBy: [], waitsOn: [], wontDo: false, color: null, page: { title: "Notes" } });
    expect(messages()).toEqual(["That would make the tickets block each other"]);
  });

  it("reads the other tickets again once a link is saved, as it shows on them too", async () => {
    const { t, find, stored } = setup([card(1), card(2)]);
    server.editTicket.mockImplementation(async () => {
      stored.cards = [card(1, { relatesTo: [2] }), card(2, { relatesTo: [1] })];
      return { ok: true, ticket: detail(1, { relatesTo: [2] }) };
    });
    await t.patch(ref(1), { relatesTo: [2] });
    await vi.waitFor(() => expect(find(2)!.relatesTo).toEqual([1]));
  });

  it("shows an epic off Today, and a ticket that is no longer one without its color", async () => {
    const { t, find } = setup([card(1, { showOnToday: true }), card(2, { type: "EPIC", color: "#0f7b6c" })]);
    const answer = deferred<{ ok: false; rejected: "missing" }>();
    server.editTicket.mockReturnValue(answer.promise);
    const both = [t.patch(ref(1), { type: "EPIC" }), t.patch(ref(2), { type: "CHORE" })];
    await tick();
    expect(find(1)).toMatchObject({ type: "EPIC", showOnToday: false });
    expect(find(2)).toMatchObject({ type: "CHORE", color: null });
    answer.resolve({ ok: false, rejected: "missing" });
    await Promise.all(both);
  });

  it("refuses a bad value without sending it", async () => {
    const { t, messages } = setup([card(1)]);
    expect(await t.patch(ref(1), { linkUrl: "nope" })).toBe(false);
    expect(messages()).toEqual(["A link must start with http:// or https://"]);
    expect(server.editTicket).not.toHaveBeenCalled();
  });
});

describe("Won't do", () => {
  const doneAt = "2026-12-20T00:00:00.000Z";

  it("comes back with its finish time when a move out of Done is undone", async () => {
    const { t, undo } = setup([card(1, { status: "DONE", doneAt, wontDo: true })]);
    server.relocateTicket.mockResolvedValue({ ok: true, ticket: card(1, { status: "NEXT" }) });
    await t.move(ref(1), { status: "NEXT" });
    undo();
    await vi.waitFor(() => expect(server.relocateTicket).toHaveBeenLastCalledWith(ref(1), { status: "DONE", place: "top", doneAt, wontDo: true }));
  });

  it("switches on a Done ticket, and Undo switches it back", async () => {
    const { t, find, undo, messages } = setup([card(1, { status: "DONE", doneAt })]);
    const answer = deferred<{ ok: true; ticket: TicketCard }>();
    server.relocateTicket.mockReturnValue(answer.promise);
    const moving = t.move(ref(1), { status: "DONE", wontDo: true });
    await vi.waitFor(() => expect(find(1)).toMatchObject({ wontDo: true, doneAt }));
    answer.resolve({ ok: true, ticket: card(1, { status: "DONE", doneAt, wontDo: true }) });
    await moving;
    expect(messages()).toEqual(["Closed as Won't do"]);
    undo();
    await vi.waitFor(() => expect(server.relocateTicket).toHaveBeenLastCalledWith(ref(1), { status: "DONE", place: "top", doneAt, wontDo: false }));
  });
});

describe("notes", () => {
  it("show once they are saved, and otherwise say why", async () => {
    const note = { id: "n", actor: "OWNER" as const, actorName: null, text: "x", createdAt: "2026-12-24T00:00:00.000Z", editedAt: null };
    const { t, one, stored } = setup([card(1)], detail(1));
    server.addNote.mockImplementation(async () => { stored.open = detail(1, { notes: [note] }); return { ok: true, ticket: stored.open }; });
    server.editNote.mockResolvedValue({ ok: false, rejected: "invalid", message: "That note changed since you opened it" });
    server.removeNote.mockRejectedValue(new Error("secret"));
    expect(await t.addNote(ref(1), "x")).toMatchObject({ ok: true });
    expect(one()!.notes).toEqual([note]);
    expect(await t.editNote(ref(1), "n", { text: "y", previous: "z" })).toEqual({ ok: false, message: "That note changed since you opened it" });
    expect(await t.removeNote(ref(1), "n", "x")).toEqual({ ok: false, message: "Could not save the note. Please try again." });
  });
});

describe("saving text", () => {
  const saved = (over: Partial<TicketDetail>) => ({ ok: true as const, ticket: detail(1, over) });

  it("turns the server's answer into what TextSaver needs, with the base the server stored", async () => {
    const { t, one, find } = setup([card(1)], detail(1));
    server.saveTicketDescription.mockResolvedValueOnce(saved({ description: "- [x] a", revision: 2, steps: { done: 1, total: 1 } }))
      .mockResolvedValueOnce({ ok: false, latest: detail(1, { description: "theirs", revision: 9 }) });
    expect(await t.saveDescription(ref(1), "- [x] a", 1)).toEqual({ ok: true, base: 2 });
    expect(server.saveTicketDescription).toHaveBeenLastCalledWith(ref(1), { text: "- [x] a", baseRevision: 1 });
    expect(one()).toMatchObject({ description: "- [x] a", revision: 2 });
    expect(find(1)?.steps).toEqual({ done: 1, total: 1 });
    expect(await t.saveDescription(ref(1), "mine", 2)).toEqual({ ok: false, latest: { text: "theirs", base: 9 } });

    server.saveTicketShortText.mockResolvedValueOnce(saved({ title: "Trimmed" })).mockResolvedValueOnce({ ok: false, latest: detail(1, { leftOff: "there" }) })
      .mockResolvedValueOnce({ ok: false, rejected: "missing" });
    expect(await t.saveShortText(ref(1), "title", " Trimmed ", "Ticket 1")).toEqual({ ok: true, base: "Trimmed" });
    expect(server.saveTicketShortText).toHaveBeenLastCalledWith(ref(1), { field: "title", text: " Trimmed ", previous: "Ticket 1" });
    expect(await t.saveShortText(ref(1), "leftOff", "here", "")).toEqual({ ok: false, latest: { text: "there", base: "there" } });
    expect(await t.saveShortText(ref(1), "leftOff", "here", "")).toEqual({ ok: false, rejected: "missing" });
  });

  it("does not send an empty title", async () => {
    const { t, find } = setup([card(1)]);
    expect(await t.saveShortText(ref(1), "title", "  ", "Ticket 1")).toMatchObject({ ok: false, rejected: "invalid" });
    expect(server.saveTicketShortText).not.toHaveBeenCalled();
    expect(find(1)?.title).toBe("Ticket 1");
  });

  it("an answer that arrives after newer text never puts the older text back", async () => {
    const older = deferred<ReturnType<typeof saved>>();
    const newer = deferred<ReturnType<typeof saved>>();
    const fields = deferred<ReturnType<typeof saved>>();
    server.saveTicketDescription.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    server.editTicket.mockReturnValueOnce(fields.promise);
    const { t, one, stored } = setup([card(1)], detail(1));
    const writes = [t.saveDescription(ref(1), "a", 1), t.patch(ref(1), { type: "BUG" }), t.saveDescription(ref(1), "ab", 2)];
    await tick();
    expect(one()).toMatchObject({ description: "ab", type: "BUG" });
    older.resolve(saved({ description: "a", revision: 2 }));
    await writes[0];
    await tick();
    expect(one()?.description).toBe("ab");
    fields.resolve(saved({ description: "a", revision: 2, type: "BUG" }));
    await writes[1];
    await tick();
    expect(one()).toMatchObject({ description: "ab", type: "BUG" });
    stored.open = detail(1, { description: "ab", revision: 3, type: "BUG" });
    newer.resolve(saved({ description: "ab", revision: 3, type: "BUG" }));
    await writes[2];
    expect(one()).toMatchObject({ description: "ab", revision: 3 });
  });

  const quiet = { onStatus: () => {}, onText: () => {} };

  it("a background read, or another change, never replaces text whose save failed", async () => {
    server.saveTicketShortText.mockRejectedValue(new Error("offline"));
    server.saveTicketDescription.mockRejectedValue(new Error("offline"));
    server.editTicket.mockResolvedValue(saved({ type: "BUG" }));
    const { t, one, find, client, stored } = setup([card(1)], detail(1));
    const title = t.editText(detail(1), "title", quiet).saver;
    const description = t.editText(detail(1), "description", { ...quiet, merge: () => null }).saver;
    cleanups.push(() => { title.dispose(); description.dispose(); });
    title.edit("typed");
    description.edit("long");
    await Promise.all([title.flush(), description.flush()]);
    await tick();
    expect(server.fetchTicket).toHaveBeenCalled(); // read again, and the server still has the old text
    expect(one()).toMatchObject({ title: "typed", description: "long", revision: 1 });
    expect(find(1)).toMatchObject({ title: "typed" });
    expect(find(1)).not.toHaveProperty("description");
    await t.patch(ref(1), { type: "BUG" });
    await client.refetchQueries();
    expect(one()).toMatchObject({ title: "typed", description: "long" });

    // Once the person has to choose, what the server holds is shown again.
    server.saveTicketShortText.mockReset();
    server.saveTicketShortText.mockResolvedValueOnce({ ok: false, latest: detail(1, { title: "theirs" }) });
    stored.cards = [card(1, { title: "theirs" })];
    // A real read always takes longer than handing the answer to the saver.
    server.fetchTickets.mockImplementation(async () => { await tick(); return { ok: true, tickets: stored.cards }; });
    await title.flush();
    expect(find(1)?.title).toBe("theirs");
    await tick();
    await tick();
    expect(find(1)?.title).toBe("theirs");
  });

  /** A server that keeps one ticket and refuses text typed over an older version, as the real one does. */
  function liveServer(stored: { cards: TicketCard[]; open: TicketDetail | null }) {
    const state = { online: true };
    const write = (over: Partial<TicketDetail>) => {
      stored.open = { ...stored.open!, ...over };
      stored.cards = [{ ...stored.cards[0], title: stored.open.title }];
    };
    server.saveTicketDescription.mockImplementation(async (_r, { text, baseRevision }) => {
      if (!state.online) throw new Error("offline");
      if (text !== stored.open!.description) {
        if (baseRevision !== stored.open!.revision) return { ok: false, latest: stored.open! };
        write({ description: text, revision: baseRevision + 1 });
      }
      return { ok: true, ticket: stored.open! };
    });
    server.saveTicketShortText.mockImplementation(async (_r, { text, previous }) => {
      if (!state.online) throw new Error("offline");
      if (text.trim() !== stored.open!.title) {
        if (previous !== stored.open!.title) return { ok: false, latest: stored.open! };
        write({ title: text.trim() });
      }
      return { ok: true, ticket: stored.open! };
    });
    return { write, online: (value: boolean) => { state.online = value; } };
  }

  /** Opens an editor the way the ticket page does: from what the query gives. */
  async function openEditor(s: ReturnType<typeof setup>, field: "title" | "description") {
    const statuses: string[] = [];
    const on = { onStatus: (status: string) => { statuses.push(status); }, onText: () => {} };
    const ticket = (await s.client.fetchQuery(ticketQuery(s.userId, ref(1))))!;
    const { saver, text } = field === "title" ? s.t.editText(ticket, field, on) : s.t.editText(ticket, field, { ...on, merge: () => null });
    cleanups.push(() => saver.dispose());
    return { saver, text, statuses, ticket };
  }

  it.each([
    ["description", { description: "assistant", revision: 2 }],
    ["title", { title: "assistant" }],
  ] as const)("reopening a ticket with a failed %s save asks, and never overwrites what an assistant wrote", async (field, theirs) => {
    for (const oldSaverFirst of [true, false]) {
      const s = setup([card(1)], detail(1, { description: "start", title: "start" }));
      const live = liveServer(s.stored);
      const left = await openEditor(s, field);
      live.online(false);
      left.saver.edit("mine");
      await left.saver.flush();
      live.write(theirs);
      live.online(true);
      if (oldSaverFirst) await left.saver.flush(); // ends in a conflict that nobody is there to see
      const again = await openEditor(s, field);
      expect(again.text).toBe("mine");
      expect(left.saver.hasUnsaved).toBe(false); // the new editor has it now, so it is not asked about twice
      again.saver.edit("mine, more");
      await again.saver.flush();
      await left.saver.flush();
      expect(again.statuses.at(-1)).toBe("conflict");
      expect(again.saver.latest).toBe("assistant");
      expect(s.stored.open![field]).toBe("assistant");
      again.saver.resolve("latest");
      expect((await openEditor(s, field)).text).toBe("assistant");
    }
  });

  it("what the caches show always keeps the revision it was typed over", async () => {
    const s = setup([card(1)], detail(1, { description: "start" }));
    const live = liveServer(s.stored);
    const { saver } = await openEditor(s, "description");
    live.online(false);
    saver.edit("mine");
    await saver.flush();
    live.write({ description: "assistant", revision: 2 });
    await s.client.refetchQueries();
    expect(s.one()).toMatchObject({ description: "mine", revision: 1 });
    saver.dispose(); // given up
    await s.client.refetchQueries();
    expect(s.one()).toMatchObject({ description: "assistant", revision: 2 });
  });

  it("reopening while the old save is still out goes on from it without asking", async () => {
    const s = setup([card(1)], detail(1, { description: "start" }));
    const live = liveServer(s.stored);
    const ticket = s.stored.open!;
    const on = { ...quiet, merge: () => null };
    const left = s.t.editText(ticket, "description", on).saver;
    left.edit("one");
    void left.flush();
    left.edit("one two");
    const statuses: string[] = [];
    const { saver, text } = s.t.editText(ticket, "description", { ...on, onStatus: (status) => statuses.push(status) });
    cleanups.push(() => saver.dispose());
    expect(text).toBe("one two");
    await tick();
    await saver.flush();
    expect(statuses.at(-1)).toBe("saved");
    expect(s.stored.open).toMatchObject({ description: "one two" });
    live.online(false);
  });

  it("forgets unsent text when its ticket or project is deleted, also when the code is used again", async () => {
    for (const how of ["ticket", "project"] as const) {
      const s = setup([card(1)], detail(1));
      const live = liveServer(s.stored);
      const { saver } = await openEditor(s, "title");
      live.online(false);
      saver.edit("typed");
      await saver.flush();
      server.removeTicket.mockResolvedValue({ ok: true });
      projects.removeProject.mockResolvedValue({ ok: true });
      if (how === "ticket") await s.t.remove(ref(1));
      else await createProjectActions(s.client, s.userId).remove(project("FERN"), "FERN");
      expect(saver.hasUnsaved, how).toBe(false);
    }
    const s = setup([card(1)], detail(1));
    const { saver } = await openEditor(s, "title");
    server.saveTicketShortText.mockRejectedValue(new Error("offline"));
    saver.edit("typed");
    await saver.flush();
    s.stored.open = detail(1, { id: "another", title: "New project's first" });
    expect(await s.client.fetchQuery(ticketQuery(s.userId, ref(1)))).toMatchObject({ title: "New project's first" });
  });
});

describe("a ticket that is gone, while a new one has its code", () => {
  const gone = { ok: false, rejected: "missing" } as const;
  const fresh = { id: "new1", title: "The new one" };

  it("names the old one in every write, and never changes or removes the new one", async () => {
    const { t, one, list, ids } = setup([card(1, fresh), card(2)], detail(1, fresh));
    const was = [list(), one()];
    for (const [action, write] of [
      [server.relocateTicket, () => t.move(ref(1), { status: "DOING" })],
      [server.editTicket, () => t.patch(ref(1), { type: "BUG" })],
      [server.removeTicket, () => t.remove(ref(1))],
      [server.saveTicketDescription, () => t.saveDescription(ref(1), "old", 1)],
      [server.saveTicketShortText, () => t.saveShortText(ref(1), "title", "old", "Ticket 1")],
    ] as const) {
      const answer = deferred<never>();
      action.mockReturnValue(answer.promise);
      const done = write();
      await tick();
      expect([list(), one()]).toEqual(was);
      answer.resolve(gone as never);
      await done;
      expect([list(), one()]).toEqual(was);
      expect(action.mock.lastCall![0]).toEqual({ key: "FERN", number: 1, id: "t1" });
    }
    expect(ids()).toEqual(["new1", "t2"]);
  });

  it("is told apart by an undo as well", async () => {
    const { t, undo, stored, client, userId, one, messages } = setup([card(1)], detail(1));
    server.removeTicket.mockResolvedValue({ ok: true });
    server.bringBackTicket.mockResolvedValue(gone);
    stored.cards = [card(1, fresh)];
    stored.open = detail(1, fresh);
    await t.remove(ref(1));
    await client.refetchQueries();
    undo();
    await tick();
    await tick();
    expect(server.bringBackTicket).toHaveBeenCalledWith({ key: "FERN", number: 1, id: "t1" });
    expect(messages().at(-1)).toBe("That ticket is no longer there");
    expect(one()).toMatchObject(fresh);
    expect(client.getQueryData(qk.tickets(userId, "FERN"))).toMatchObject([fresh]);
  });

  it("and a project that is gone leaves the new project with its code", async () => {
    const { client, userId } = setup([card(1, fresh)], detail(1, fresh));
    client.setQueryData(qk.projects(userId), [project("FERN", { id: "newP" })]);
    projects.editProject.mockResolvedValue(gone);
    projects.removeProject.mockResolvedValue(gone);
    const p = createProjectActions(client, userId);
    expect(await p.edit(project("FERN", { id: "oldP" }), { name: "x" })).toMatchObject({ ok: false });
    expect(await p.remove(project("FERN", { id: "oldP" }), "FERN")).toMatchObject({ ok: false });
    expect(projects.editProject.mock.lastCall![0]).toEqual({ key: "FERN", id: "oldP" });
    expect(projects.removeProject.mock.lastCall![0]).toEqual({ key: "FERN", id: "oldP" });
    expect(client.getQueryData(qk.projects(userId))).toMatchObject([{ id: "newP", name: "FERN" }]);
    expect(client.getQueryData(qk.tickets(userId, "FERN"))).toMatchObject([fresh]);
  });
});

describe("text left in the browser", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null, getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const copy = (userId: string, id: string, projectKey = "FERN") =>
    writeCopy(localStorage, userId, id, "tab", { field: "title", projectKey, text: "typed", baseText: "", baseRevision: null, at: Date.now() });
  const warned = () => ticketDraftsFingerprint(localStorage) !== "";

  it("of a deleted ticket is kept for Undo, and only warned about while the ticket is there", async () => {
    const { t, userId, undo } = setup([card(1)]);
    copy(userId, "t1");
    server.removeTicket.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true });
    await t.remove(ref(1));
    expect(warned()).toBe(true);
    await t.remove(ref(1));
    expect([store.size, warned()]).toEqual([1, false]);
    server.bringBackTicket.mockResolvedValue({ ok: true, ticket: detail(1) });
    undo();
    await tick();
    await tick();
    expect(warned()).toBe(true);
  });

  it("goes with a deleted project, but not when the delete fails", async () => {
    const { client, userId } = setup([card(1)]);
    copy(userId, "t1");
    copy(userId, "t9", "SIDE");
    const p = createProjectActions(client, userId);
    projects.removeProject.mockResolvedValueOnce({ ok: false, rejected: "missing" }).mockResolvedValue({ ok: true });
    await p.remove(project("FERN"), "FERN");
    expect(store.size).toBe(2);
    await p.remove(project("FERN"), "FERN");
    expect([...store.keys()]).toEqual([`fern.ticket.draft.${userId}.t9.tab.title`]);
  });
});

describe("reading", () => {
  it("gives null for a missing project or ticket, and waits for writes to finish", async () => {
    const answer = deferred<{ ok: true; ticket: TicketCard }>();
    server.relocateTicket.mockReturnValue(answer.promise);
    const { t, client, userId } = setup([card(1)]);
    const moved = t.move(ref(1), { status: "NEXT" });
    server.fetchTicket.mockResolvedValue({ ok: false, rejected: "missing" });
    const read = client.fetchQuery(ticketQuery(userId, ref(9)));
    await tick();
    expect(server.fetchTicket).not.toHaveBeenCalled();
    answer.resolve({ ok: true, ticket: card(1, { status: "NEXT" }) });
    await moved;
    expect(await read).toBeNull();
    server.fetchTickets.mockResolvedValue({ ok: false, rejected: "missing" });
    expect(await client.fetchQuery({ ...ticketsQuery(userId, "NOPE") })).toBeNull();
  });
});

describe("reading during a write", () => {
  it("reads another project's board once the write is settled, instead of leaving it stale", async () => {
    const answer = deferred<{ ok: true; ticket: TicketCard }>();
    server.relocateTicket.mockReturnValue(answer.promise);
    const { t, client, userId } = setup([card(1)]);
    client.setQueryData(qk.tickets(userId, "SIDE"), [card(5, { key: "SIDE" })], { updatedAt: 1 });
    const moved = t.move(ref(1), { status: "NEXT" });
    cleanups.push(new QueryObserver(client, ticketsQuery(userId, "SIDE")).subscribe(() => {}));
    await tick();
    expect(server.fetchTickets).not.toHaveBeenCalled();
    answer.resolve({ ok: true, ticket: card(1, { status: "NEXT" }) });
    await moved;
    await tick();
    expect(server.fetchTickets).toHaveBeenCalledWith("SIDE");
  });
});

describe("projects", () => {
  function openProjects(initial: ProjectView[]) {
    const userId = `u${++nextUser}`;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(qk.projects(userId), initial);
    cleanups.push(() => client.clear());
    return { userId, client, p: createProjectActions(client, userId), keys: () => client.getQueryData<ProjectView[]>(qk.projects(userId))!.map((x) => x.key) };
  }

  it("shows a new, parked or deleted project without waiting for the next read, with parked ones last", async () => {
    const { p, keys, client, userId } = openProjects([project("AA"), project("PP", { parked: true })]);
    projects.addProject.mockResolvedValue({ ok: true, project: project("NN") });
    expect(await p.create({ key: "NN", name: "n", color: "#7a2fc2" })).toMatchObject({ ok: true, project: { key: "NN" } });
    expect(keys()).toEqual(["AA", "NN", "PP"]);
    projects.editProject.mockResolvedValue({ ok: true, project: project("AA", { parked: true }) });
    expect(await p.edit(project("AA"), { parked: true })).toMatchObject({ ok: true });
    expect(keys()).toEqual(["NN", "AA", "PP"]);
    client.setQueryData(qk.tickets(userId, "NN"), [card(1)]);
    client.setQueryData(qk.ticket(userId, "NN", 1), detail(1));
    projects.removeProject.mockResolvedValue({ ok: true });
    expect(await p.remove(project("NN"), "NN")).toEqual({ ok: true });
    expect(projects.removeProject).toHaveBeenCalledWith({ key: "NN", id: "NN" }, "NN");
    expect(keys()).toEqual(["AA", "PP"]);
    // A later project may take the same code, and must not open with these tickets.
    expect(client.getQueryData(qk.tickets(userId, "NN"))).toBeUndefined();
    expect(client.getQueryData(qk.ticket(userId, "NN", 1))).toBeUndefined();
  });

  it("gives the form the sentence to show, and never an internal one", async () => {
    const { p, keys } = openProjects([project("AA")]);
    projects.addProject.mockResolvedValue({ ok: false, rejected: "invalid", message: "You already use that short code" });
    projects.editProject.mockResolvedValue({ ok: false, rejected: "missing" });
    projects.removeProject.mockRejectedValue(new Error("secret"));
    expect(await p.create({ key: "AA", name: "n", color: "#7a2fc2" })).toEqual({ ok: false, message: "You already use that short code" });
    expect(await p.edit(project("AA"), {})).toEqual({ ok: false, message: "That project is no longer there" });
    expect(await p.remove(project("AA"), "AA")).toEqual({ ok: false, message: "Could not delete the project. Please try again." });
    expect(keys()).toEqual(["AA"]);
  });

  it("reads the list, and throws what cannot be shown as a list", async () => {
    const { client, userId } = openProjects([]);
    projects.fetchProjects.mockResolvedValueOnce({ ok: true, projects: [project("AA")] });
    expect(await client.fetchQuery({ ...projectsQuery(userId), staleTime: 0 })).toMatchObject([{ key: "AA" }]);
    projects.fetchProjects.mockResolvedValueOnce({ ok: false, rejected: "invalid" });
    await expect(client.fetchQuery({ ...projectsQuery(userId), staleTime: 0 })).rejects.toThrow("Could not read the projects");
  });
});

it("counts a new note on the board's card at once", async () => {
  const { t, find } = setup([card(1)]);
  server.addNote.mockResolvedValue({ ok: true, ticket: detail(1, { noteCount: 1 }) });
  await t.addNote(ref(1), "x"); // before the board is read again
  expect(find(1)).toMatchObject({ noteCount: 1 });
});

describe("changing many tickets", () => {
  const name = (number: number) => ({ id: `t${number}`, number });

  it("shows the change at once, and puts all of it back when it is refused", async () => {
    const answer = deferred<Awaited<ReturnType<typeof actions.editTickets>>>();
    server.editTickets.mockReturnValue(answer.promise);
    const { t, ids, find, messages } = setup([card(1), card(2, { labels: ["ui"] }), card(3)]);
    const saved = t.changeMany("FERN", [{ ...name(1), move: { status: "DOING" } }, { ...name(2), label: { name: "speed", on: true } }], "2 tickets changed");
    await tick();
    expect([find(1)?.status, find(2)?.labels, find(3)?.status]).toEqual(["DOING", ["ui", "speed"], "BACKLOG"]);
    answer.resolve({ ok: false, rejected: "invalid", message: "FERN-2: At most 10 labels" });
    expect(await saved).toBe(false);
    expect([find(1)?.status, find(2)?.labels]).toEqual(["BACKLOG", ["ui"]]);
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    expect(messages()).toEqual(["2 tickets changed", "FERN-2: At most 10 labels"]);
  });

  it("undoes them all in one save, each to its own place and fields", async () => {
    const done = "2026-12-20T10:00:00.000Z";
    const { t, stored, ids, undo, messages } = setup([
      card(1, { showOnToday: true }), card(2), card(3), card(4, { status: "DONE", wontDo: true, doneAt: done, priority: "LOW" }),
    ]);
    const standing = (over: object) => ({ type: "IDEA" as const, status: "BACKLOG" as const, wontDo: false, priority: null, size: null, labels: [], dueDate: null, parent: null, color: null, showOnToday: false, doneAt: null, ...over });
    const after = standing({ status: "DONE", priority: "HIGH", doneAt: "2026-12-25T00:00:00.000Z" });
    // An assistant had set 2 to Urgent, which this browser did not know yet.
    server.editTickets.mockImplementation(async () => ({ ok: true, tickets: [], was: [
      { id: "t2", before: standing({ priority: "URGENT" }), after }, { id: "t1", before: standing({ showOnToday: true }), after },
      { id: "t4", before: standing({ status: "DONE", wontDo: true, doneAt: done, priority: "LOW" }), after },
    ] }));
    const cards = stored.cards;
    stored.cards = [card(3), card(1, { status: "DONE", doneAt: "2026-12-25T00:00:00.000Z" }), card(2, { status: "DONE" }), card(4, { status: "DONE", doneAt: done, priority: "HIGH" })];
    await t.changeMany("FERN", [2, 1, 4].map((n) => ({ ...name(n), move: { status: "DONE" as const, wontDo: false }, patch: { priority: "HIGH" as const } })), "3 tickets moved");
    await tick();
    stored.cards = cards;
    undo();
    await vi.waitFor(() => expect(messages().at(-1)).toBe("Changed back"));
    expect(server.editTickets).toHaveBeenCalledTimes(2);
    expect(server.editTickets.mock.lastCall).toEqual(["FERN", [
      { ...name(1), move: { status: "BACKLOG", place: "top" }, patch: { priority: null, showOnToday: true }, expect: { priority: "HIGH", status: "DONE", wontDo: false } },
      { ...name(2), move: { status: "BACKLOG", place: { after: "t1" } }, patch: { priority: "URGENT" }, expect: { priority: "HIGH", status: "DONE", wontDo: false } },
      { ...name(4), move: { status: "DONE", place: "top", doneAt: done, wontDo: true }, patch: { priority: "LOW" }, expect: { priority: "HIGH", status: "DONE", wontDo: false } },
    ]]);
    expect(ids()).toEqual(["t1", "t2", "t3", "t4"]);
  });

  it("undoes a label by the labels each ticket had", async () => {
    const { t, undo, messages } = setup([card(1, { labels: ["ui"] })]);
    const standing = (labels: string[]) => ({ type: "IDEA" as const, status: "BACKLOG" as const, wontDo: false, priority: null, size: null, labels, dueDate: null, parent: null, color: null, showOnToday: false, doneAt: null });
    server.editTickets.mockResolvedValue({ ok: true, tickets: [], was: [{ id: "t1", before: standing(["ui", "urgent"]), after: standing(["ui", "urgent", "docs"]) }] });
    await t.changeMany("FERN", [{ ...name(1), label: { name: "docs", on: true } }], "labeled");
    undo();
    await vi.waitFor(() => expect(messages().at(-1)).toBe("Changed back"));
    expect(server.editTickets.mock.lastCall).toEqual(["FERN", [{ ...name(1), patch: { labels: ["ui", "urgent"] }, expect: { labels: ["ui", "urgent", "docs"] } }]]);
  });

  it("deletes many, and brings them back to their places", async () => {
    const { t, stored, ids, undo, messages } = setup([card(1), card(2), card(3)]);
    const cards = stored.cards;
    server.removeTickets.mockResolvedValue({ ok: true });
    stored.cards = [card(2)];
    expect(await t.removeMany([ref(1), ref(3)])).toBe(true);
    expect(ids()).toEqual(["t2"]);
    server.bringBackTickets.mockResolvedValue({ ok: true, tickets: [card(1), card(3)] });
    stored.cards = cards;
    undo();
    await vi.waitFor(() => expect(messages().at(-1)).toBe("2 tickets are back"));
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    expect(server.bringBackTickets).toHaveBeenCalledWith("FERN", [name(1), name(3)]);
  });
});
