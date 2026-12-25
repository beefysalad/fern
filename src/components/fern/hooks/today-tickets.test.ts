import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { TicketCard } from "@/lib/fern/tickets";

vi.mock("@/app/actions/tickets", () => ({ fetchTodayTickets: vi.fn(), finishTicket: vi.fn(), undoFinishTicket: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn() }) }));

import * as actions from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { writeInOrder } from "./project-writes";
import { createTodayTicketActions, todayTicketsQuery } from "./today-tickets";

const server = vi.mocked(actions);

const card = (number: number): TicketCard => ({
  id: `t${number}`, key: "FERN", number, title: `Ticket ${number}`, status: "DOING", type: "IDEA", leftOff: "", priority: null, prUrl: null, branch: null,
  dueDate: null, size: null, labels: [], blockedBy: [], relatesTo: [], parent: null, startDate: null, issueUrl: null, shipsIn: null, environment: null, pageId: null, linkUrl: null, showOnToday: true, doneAt: null,
  createdAt: "2026-12-24T00:00:00.000Z", steps: null, waitsOn: [], noteCount: 0, updatedAt: "2026-12-24T00:00:00.000Z", wontDo: false, color: null,
});
const before = { status: "DOING" as const, showOnToday: true, after: null };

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

/** A Today page that is open, with a server whose list the test can change. */
function setup(cards: TicketCard[]) {
  const userId = `today${++nextUser}`;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const stored = { cards };
  server.fetchTodayTickets.mockImplementation(async () => ({ ok: true, tickets: stored.cards }));
  client.setQueryData(qk.ticketsToday(userId), cards);
  const stop = new QueryObserver(client, { ...todayTicketsQuery(userId), refetchOnMount: false }).subscribe(() => {});
  cleanups.push(() => { stop(); client.clear(); });
  const toast = vi.fn<(message: string, undo?: () => void) => void>();
  return {
    client, userId, stored, toast, t: createTodayTicketActions(client, userId, toast),
    ids: () => (client.getQueryData<TicketCard[]>(qk.ticketsToday(userId)) ?? []).map((c) => c.id),
  };
}

describe("checking a ticket off on Today", () => {
  it("takes it off at once, then offers Undo, which puts it back in its place", async () => {
    const answer = deferred<{ ok: true; before: typeof before }>();
    server.finishTicket.mockReturnValue(answer.promise);
    const { t, ids, toast, stored } = setup([card(1), card(2), card(3)]);
    const saving = t.complete(card(2));
    await tick();
    expect(ids()).toEqual(["t1", "t3"]);
    stored.cards = [card(1), card(3)];
    answer.resolve({ ok: true, before });
    await saving;
    expect(toast).toHaveBeenLastCalledWith("FERN-2 done", expect.any(Function));
    expect(server.finishTicket).toHaveBeenCalledExactlyOnceWith({ key: "FERN", number: 2, id: "t2" });

    const back = deferred<{ ok: true }>();
    server.undoFinishTicket.mockReturnValue(back.promise);
    const undo = toast.mock.lastCall![1]!;
    undo();
    undo();
    await tick();
    expect(ids()).toEqual(["t1", "t2", "t3"]);
    stored.cards = [card(1), card(2), card(3)];
    back.resolve({ ok: true });
    await tick();
    await tick();
    expect(server.undoFinishTicket).toHaveBeenCalledExactlyOnceWith({ key: "FERN", number: 2, id: "t2" }, before);
    expect(toast).toHaveBeenLastCalledWith("Moved back");
    expect(ids()).toEqual(["t1", "t2", "t3"]);
  });

  it("completes once on a double click", async () => {
    server.finishTicket.mockResolvedValue({ ok: true, before });
    const { t, toast, stored } = setup([card(1)]);
    stored.cards = [];
    await Promise.all([t.complete(card(1)), t.complete(card(1))]);
    expect(server.finishTicket).toHaveBeenCalledOnce();
    expect(toast).toHaveBeenCalledOnce();
  });

  it("offers no Undo for a ticket that was already Done", async () => {
    server.finishTicket.mockResolvedValue({ ok: true, before: { status: "DONE", showOnToday: false, after: null } });
    const { t, toast, stored } = setup([card(1)]);
    stored.cards = [];
    await t.complete(card(1));
    expect(toast.mock.calls).toEqual([["FERN-1 was already done"]]);
  });

  it("brings the ticket back and says so when the save fails, even with no connection", async () => {
    server.finishTicket.mockRejectedValue(new Error("offline"));
    const { t, ids, toast } = setup([card(1), card(2)]);
    server.fetchTodayTickets.mockRejectedValue(new Error("offline"));
    await t.complete(card(1));
    expect(ids()).toEqual(["t1", "t2"]);
    expect(toast.mock.calls).toEqual([["Could not update the ticket. Please try again."]]);
  });

  it("takes it off again and offers Undo again when undoing fails", async () => {
    server.finishTicket.mockResolvedValue({ ok: true, before });
    server.undoFinishTicket.mockRejectedValue(new Error("offline"));
    const { t, ids, toast, stored } = setup([card(1)]);
    stored.cards = [];
    await t.complete(card(1));
    toast.mock.lastCall![1]!();
    await tick();
    await tick();
    expect(ids()).toEqual([]);
    expect(toast).toHaveBeenLastCalledWith("Could not undo that. Please try again.", expect.any(Function));
  });

  it("does not let a read from before the save put the ticket back", async () => {
    const answer = deferred<{ ok: true; before: typeof before }>();
    server.finishTicket.mockReturnValue(answer.promise);
    const { t, ids, client, userId, stored } = setup([card(1)]);
    const old = deferred<{ ok: true; tickets: TicketCard[] }>();
    server.fetchTodayTickets.mockReturnValueOnce(old.promise);
    void client.refetchQueries({ queryKey: qk.ticketsToday(userId) });
    await tick();
    const saving = t.complete(card(1));
    await tick();
    old.resolve({ ok: true, tickets: [card(1)] });
    await tick();
    expect(ids()).toEqual([]);
    stored.cards = [];
    answer.resolve({ ok: true, before });
    await saving;
    await tick();
    expect(ids()).toEqual([]);
  });
});

describe("a ticket changed elsewhere while Today is open", () => {
  it.each([
    ["saved", async () => ({ ok: true })],
    ["failed", async () => { throw new Error("offline"); }],
  ])("reads the list again once the write has %s", async (_name, send) => {
    const { client, userId, ids, stored } = setup([card(1)]);
    stored.cards = [card(1), card(2)];
    await writeInOrder(client, userId, send).catch(() => {});
    await tick();
    expect(ids()).toEqual(["t1", "t2"]);
  });

  it("waits until no write is left", async () => {
    const { client, userId } = setup([card(1)]);
    const second = deferred<void>();
    const first = writeInOrder(client, userId, async () => {});
    const later = writeInOrder(client, userId, () => second.promise);
    await first;
    await tick();
    expect(server.fetchTodayTickets).not.toHaveBeenCalled();
    second.resolve();
    await later;
    await tick();
    expect(server.fetchTodayTickets).toHaveBeenCalledOnce();
  });
});
