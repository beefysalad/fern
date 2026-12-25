"use client";

import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { fetchTodayTickets, finishTicket, undoFinishTicket } from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { refOf, type TicketCard } from "@/lib/fern/tickets";
import { canUndo } from "@/lib/fern/today-tickets";
import type { Rejected } from "@/server/action-reply";
import { useFern } from "../store";
import { orMessage, readBetweenWrites, writeInOrder } from "./project-writes";
import { keepUnsent } from "./ticket-texts";
import { GONE, notUndone, offerUndo, UNDO_FAILED } from "./tickets";

/** Read again on every visit and focus, because a ticket can be changed on its page, a board or by an assistant. */
export const todayTicketsQuery = (userId: string) => ({
  queryKey: qk.ticketsToday(userId),
  queryFn: readBetweenWrites(async () => {
    const result = await fetchTodayTickets();
    if (!result.ok) throw new Error("Could not read today's tickets");
    return result.tickets.map(keepUnsent);
  }),
  enabled: !!userId,
  staleTime: 0,
});

/** The writes are independent of React; the hook supplies the account, client and toast. */
export function createTodayTicketActions(client: QueryClient, userId: string, toast: (message: string, undo?: () => void) => void) {
  const queryKey = qk.ticketsToday(userId);
  const finishing = new Set<string>();

  /** Puts the ticket on the list at `at`, or takes it off. */
  const put = (ticket: TicketCard, at: number, there: boolean) => client.setQueryData<TicketCard[]>(queryKey, (cards) => {
    if (!cards) return cards;
    const others = cards.filter((c) => c.id !== ticket.id);
    return there ? others.toSpliced(at, 0, ticket) : others;
  });

  /** Shows the change at once and takes it back when the save fails. `writeInOrder` reads the list again afterwards. */
  const write = async <T extends { ok: true }>(ticket: TicketCard, at: number, there: boolean, send: () => Promise<T | Rejected>, say: typeof UNDO_FAILED) => {
    const saving = orMessage(writeInOrder(client, userId, send), say);
    // Cancelled once the write is in line: a read that starts from now on waits for it.
    await client.cancelQueries({ queryKey });
    put(ticket, at, there);
    const result = await saving;
    if (!result.ok) put(ticket, at, !there);
    return result;
  };

  const complete = async (ticket: TicketCard): Promise<void> => {
    // A double click: the first reply is the one that knows what the ticket was.
    if (finishing.has(ticket.id)) return;
    finishing.add(ticket.id);
    const ref = { key: ticket.key, number: ticket.number, id: ticket.id };
    const at = client.getQueryData<TicketCard[]>(queryKey)?.findIndex((c) => c.id === ticket.id) ?? 0;
    const done = await write(ticket, at, false, () => finishTicket(ref), { missing: GONE, failed: "Could not update the ticket. Please try again." });
    finishing.delete(ticket.id);
    if (!done.ok) return toast(done.message);
    if (!canUndo(done.before)) return toast(`${refOf(ref)} was already done`);

    offerUndo(toast, `${refOf(ref)} done`, async () => {
      const back = await write(ticket, at, true, () => undoFinishTicket(ref, done.before), UNDO_FAILED);
      return back.ok ? { message: "Moved back" } : notUndone(back);
    });
  };

  return { complete };
}

/** The tickets on Today. `on` is false while Projects is switched off: then nothing is read. Empty until they have loaded, and when they could not be read. */
export function useTodayTickets(on = true): { tickets: TicketCard[]; complete: (t: TicketCard) => void } {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  const client = useQueryClient();
  const { toast, appliedToday } = useFern();
  const actions = useMemo(() => createTodayTicketActions(client, userId, toast), [client, userId, toast]);
  const query = useQuery({ ...todayTicketsQuery(userId), enabled: on && !!userId });
  // Tickets become due at midnight. The rest of Today turns over with this day too, which is the server's and not this device's.
  const day = useRef(appliedToday);
  useEffect(() => {
    if (day.current && day.current !== appliedToday) void client.invalidateQueries({ queryKey: qk.ticketsToday(userId) });
    day.current = appliedToday;
  }, [appliedToday, client, userId]);
  return { tickets: query.data ?? [], complete: actions.complete };
}
