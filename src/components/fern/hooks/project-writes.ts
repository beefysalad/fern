// How the browser reads and writes projects and tickets. One place, because a ticket change also changes its project's counts.
import type { QueryClient, QueryFunctionContext } from "@tanstack/react-query";
import { createPendingGroup, invalidateWhenIdle, runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { createLedger, type Ledger } from "@/lib/fern/optimistic-ledger";
import type { TicketCard, TicketDetail, TicketRef } from "@/lib/fern/tickets";
import type { Rejected } from "@/server/action-reply";

/** Shared by every project and ticket write, so nothing is read again while any of them is unfinished. */
const group = createPendingGroup();
const listLedger = createLedger<TicketCard[]>();
const ticketLedger = createLedger<TicketDetail | null>();

/** One write's place in the line: when it is on screen, and when it is settled. */
type Turn = { shown: Promise<void>; settled: Promise<void> };
let last: Turn = { shown: Promise.resolve(), settled: Promise.resolve() };

/** A value with one write applied: as expected at first, and as the server answered once there is a reply. */
type Show<T, R> = (value: T, reply?: R) => T;
export type Views<R> = { ref: TicketRef; card?: Show<TicketCard[], R>; ticket?: Show<TicketDetail | null, R> };

/**
 * Runs one write. It shows at once in the caches that are loaded, is sent after every earlier write has settled (so the
 * server sees them in the order they were made), and is undone there when `send` throws. Everything it touched, the
 * projects with their counts and Today's tickets are read again once no write is left; the answer does not wait for that.
 */
export async function writeInOrder<R>(client: QueryClient, userId: string, send: () => Promise<R>, views?: Views<R>): Promise<R> {
  const before = last;
  let shown!: () => void;
  let settled!: () => void;
  last = { shown: new Promise((resolve) => { shown = resolve; }), settled: new Promise((resolve) => { settled = resolve; }) };
  group.count++;
  let reply: R | undefined;
  let run = async (): Promise<R> => {
    shown();
    await before.settled;
    reply = await send();
    return reply;
  };
  const showIn = <T,>(ledger: Ledger<T>, queryKey: readonly unknown[], show: Show<T, R>) => {
    const next = run;
    run = () => runOptimistic<T | null, T, R>({
      client, ledger, group, queryKey, itemKey: "all",
      // Null is a project or ticket that is missing, so there is nothing to change.
      read: (data) => data ?? undefined, write: (_data, value) => value,
      apply: (value) => (value === null ? value : show(value, reply)),
      send: next,
    });
  };
  if (views?.card) showIn(listLedger, qk.tickets(userId, views.ref.key), views.card);
  if (views?.ticket) showIn(ticketLedger, qk.ticket(userId, views.ref.key, views.ref.number), views.ticket);
  try {
    await before.shown;
    return await run();
  } finally {
    group.count--;
    shown();
    // Never before an earlier write, or a waiting read would find writes left and nothing to wait for.
    void before.settled.then(settled);
    // Queued first, so that one flush reads both: a second flush would start the first one's reads over.
    const today = qk.ticketsToday(userId);
    group.keys.set(JSON.stringify(today), today);
    void invalidateWhenIdle(client, group, qk.projects(userId));
  }
}

/** A query function that waits for unfinished writes, because an answer from the middle of one could be older than what is on screen. */
export const readBetweenWrites = <T,>(read: () => Promise<T>) => async ({ signal }: QueryFunctionContext): Promise<T> => {
  while (group.count > 0) await last.settled;
  signal.throwIfAborted();
  return read();
};

export type Failed = { ok: false; message: string };

/** The result of a write, or the sentence to show when it did not happen. Never an internal error's text. */
export async function orMessage<T extends { ok: true }>(work: Promise<T | Rejected>, say: { missing: string; failed: string }): Promise<T | Failed> {
  const result = await work.catch(() => null);
  if (result?.ok) return result;
  return { ok: false, message: result?.rejected === "missing" ? say.missing : result?.message ?? say.failed };
}
