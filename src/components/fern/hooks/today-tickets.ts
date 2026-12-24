"use client";

import { useMemo } from "react";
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

const GONE = "That ticket is no longer there";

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

  /** Shows the change at once and takes it back when the save fails. The list is read again when the write is over. */
  const write = async <T extends { ok: true }>(ticket: TicketCard, at: number, there: boolean, send: () => Promise<T | Rejected>, failed: string) => {
    const saving = orMessage(writeInOrder(client, userId, send), { missing: GONE, failed });
    // Cancelled once the write is in line: a read that starts from now on waits for it.
    await client.cancelQueries({ queryKey });
    put(ticket, at, there);
    const result = await saving;
    if (!result.ok) put(ticket, at, !there);
    void client.invalidateQueries({ queryKey });
    return result;
  };

  const complete = async (ticket: TicketCard): Promise<void> => {
    // A double click: the first reply is the one that knows what the ticket was.
    if (finishing.has(ticket.id)) return;
    finishing.add(ticket.id);
    const ref = { key: ticket.key, number: ticket.number };
    const at = client.getQueryData<TicketCard[]>(queryKey)?.findIndex((c) => c.id === ticket.id) ?? 0;
    const done = await write(ticket, at, false, () => finishTicket(ref), "Could not update the ticket. Please try again.");
    finishing.delete(ticket.id);
    if (!done.ok) return toast(done.message);
    if (!canUndo(done.before)) return toast(`${refOf(ref)} was already done`);

    const offerUndo = (message: string) => {
      let pressed = false;
      toast(message, () => {
        if (pressed) return;
        pressed = true;
        void write(ticket, at, true, () => undoFinishTicket(ref, done.before), "Could not undo that. Please try again.").then((back) => {
          if (back.ok) toast("Moved back");
          else if (back.message === GONE) toast(GONE);
          else offerUndo(back.message);
        });
      });
    };
    offerUndo(`${refOf(ref)} done`);
  };

  return { complete };
}

/** The tickets on Today. Empty until they have loaded, and when they could not be read. */
export function useTodayTickets(): { tickets: TicketCard[]; complete: (t: TicketCard) => void } {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  const client = useQueryClient();
  const { toast } = useFern();
  const actions = useMemo(() => createTodayTicketActions(client, userId, toast), [client, userId, toast]);
  const query = useQuery(todayTicketsQuery(userId));
  return { tickets: query.data ?? [], complete: actions.complete };
}
