"use client";

import { useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  addNote, addTicket, bringBackTicket, bringBackTickets, editNote, editTicket, editTickets, fetchTicket, fetchTickets, relocateTicket, removeNote, removeTicket, removeTickets, saveTicketDescription, saveTicketShortText,
} from "@/app/actions/tickets";
import { qk } from "@/components/query-keys";
import { markNoteDrafts } from "@/lib/fern/note-drafts";
import { authClient } from "@/lib/auth-client";
import { markCopies } from "@/lib/fern/ticket-drafts";
import type { TextSaver, TextSaveReply, TextStatus } from "@/lib/fern/text-saver";
import {
  placeCard, refOf, STATUSES, ticketPatchSchema, withLabel,
  type BulkChange, type BulkFields, type ExactProject, type ExactTicket, type Expected, type LaneFields, type Place, type TicketCard, type TicketDetail, type TicketInput, type TicketPatch, type TicketRef, type TicketStatus, type WasChanged,
} from "@/lib/fern/tickets";
import type { Rejected } from "@/server/action-reply";
import type { TextReply } from "@/server/tickets";
import { useFern } from "../store";
import { orMessage, readBetweenWrites, writeInOrder, type Views } from "./project-writes";
import { forgetTicket, inBrowser, keepUnsent, takeOver, type TextField } from "./ticket-texts";

type OnText = { onStatus: (status: TextStatus) => void; onText: (text: string) => void };
type OnDescription = OnText & { merge: (base: string, latest: string, mine: string) => string | null };
type Toast = (message: string, undo?: () => void) => void;

/** `fields` changes with the column in one save, for a card dropped in another lane. */
type To = { status: TicketStatus; place?: Place; wontDo?: boolean; fields?: LaneFields };

export const GONE = "That ticket is no longer there";

/** `again` offers the Undo once more. */
export type Undone = { message: string; again?: boolean };

/** Shows `message` with an Undo that runs once, and that is offered again when undoing failed. */
export function offerUndo(toast: Toast, message: string, undo: () => Promise<Undone | null>): void {
  let pressed = false;
  toast(message, () => {
    if (pressed) return;
    pressed = true;
    void undo().then((done) => {
      if (done?.again) offerUndo(toast, done.message, undo);
      else if (done) toast(done.message);
    });
  });
}

export const notUndone = (failed: { message: string }): Undone => ({ message: failed.message, again: failed.message !== GONE });
export const UNDO_FAILED = { missing: GONE, failed: "Could not undo that. Please try again." };

/** Finish times this browser made up while a move was unsaved. They are never sent back, as its clock may be ahead. */
const guessed = new Set<string>();
const noteGuess = <T extends TicketCard>(was: T, moved: T): T => {
  if (moved.doneAt && moved.doneAt !== was.doneAt) guessed.add(moved.doneAt);
  return moved;
};

/** Null when there is no such project. Always read again on opening, because an assistant may have changed it. */
export const ticketsQuery = (userId: string, key: string) => ({
  queryKey: qk.tickets(userId, key),
  queryFn: readBetweenWrites(async () => {
    const result = await fetchTickets(key);
    return result.ok ? result.tickets.map(keepUnsent) : null;
  }),
  enabled: !!userId,
  staleTime: 0,
});

/** Null when there is no such ticket. Read fresh each time it opens, as pages are, so nobody types over a stale copy. */
export const ticketQuery = (userId: string, ref: TicketRef) => ({
  queryKey: qk.ticket(userId, ref.key, ref.number),
  queryFn: readBetweenWrites(async () => {
    const result = await fetchTicket({ key: ref.key, number: ref.number });
    return result.ok ? keepUnsent(result.ticket) : null;
  }),
  enabled: !!userId,
  staleTime: 0,
  gcTime: 0,
});

function cardOf(ticket: TicketDetail): TicketCard {
  const card: TicketCard & Partial<TicketDetail> = { ...ticket };
  delete card.description;
  delete card.revision;
  delete card.page;
  delete card.notes;
  delete card.history;
  delete card.blocks;
  delete card.subTickets;
  return card;
}

/** The cards with `card` in them at `place`, whether or not it was there before. */
const putCard = (cards: TicketCard[], card: TicketCard, place: Place) =>
  placeCard([...cards.filter((c) => c.id !== card.id), card], card.id, card.status, place);

const columnIds = (cards: TicketCard[], status: TicketStatus) => cards.filter((c) => c.status === status).map((c) => c.id);

/** Remembers where a card is, and later finds that place again: by the card above it, else the one below, else the top. */
function rememberPlace(cards: TicketCard[], card: TicketCard): (now: TicketCard[]) => Place {
  const column = columnIds(cards, card.status);
  const at = column.indexOf(card.id);
  const [above, below] = [column[at - 1], column[at + 1]];
  return (now) => {
    const ids = columnIds(now, card.status);
    if (ids.includes(above)) return { after: above };
    return ids.includes(below) ? { before: below } : "top";
  };
}

/** The query/cache operations are independent of React; the hooks supply the account, client and toast. */
export function createTicketActions(client: QueryClient, userId: string, toast: Toast) {
  const cardsOf = (key: string) => client.getQueryData<TicketCard[] | null>(qk.tickets(userId, key)) ?? [];
  // By id, as a new ticket may have the code of one that a page still shows.
  const find = (ref: ExactTicket): TicketCard | undefined =>
    [...cardsOf(ref.key), client.getQueryData<TicketDetail | null>(qk.ticket(userId, ref.key, ref.number))].find((t) => t?.id === ref.id) ?? undefined;
  const refFor = ({ key, number, id }: ExactTicket): ExactTicket => ({ key, number, id });

  /** Applies one change to the ticket, both as a card and as the open page. */
  const both = <R,>(ref: ExactTicket, show: <T extends TicketCard>(ticket: T, reply?: R) => T): Views<R> => ({
    ref,
    card: (cards, reply) => cards.map((c) => (c.id === ref.id ? show(c, reply) : c)),
    ticket: (ticket, reply) => (ticket?.id === ref.id ? show(ticket, reply) : ticket),
  });

  const relocate = (ref: ExactTicket, { status, place, doneAt, wontDo, fields }: To & { doneAt?: string }) => {
    const shown = place ?? "top";
    const at = <T extends TicketCard>(ticket: T): T => ({ ...ticket, ...fields, ...(doneAt === undefined ? {} : { doneAt }) });
    return writeInOrder(client, userId, () => relocateTicket(ref, { status, ...(place === undefined ? {} : { place }), ...(doneAt === undefined ? {} : { doneAt }), ...(wontDo === undefined ? {} : { wontDo }), ...(fields ? { fields } : {}) }), {
      ref,
      card: (cards, reply) => {
        if (reply && !reply.ok) return cards;
        const card = cards.find((c) => c.id === ref.id);
        // Without a place, a card that stays in its column stays where it is.
        const moved = card && (place !== undefined || card.status !== status || wontDo !== undefined) ? placeCard(cards, card.id, status, shown, wontDo) : cards;
        return moved.map((c) => (c.id === ref.id ? (reply ? keepUnsent(reply.ticket) : at(noteGuess(card ?? c, c))) : c));
      },
      ticket: (ticket, reply) => {
        if (ticket?.id !== ref.id || (reply && !reply.ok)) return ticket;
        return { ...ticket, ...(reply ? keepUnsent(reply.ticket) : at(noteGuess<TicketCard>(ticket, placeCard([ticket], ticket.id, status, "top", wontDo)[0]))) };
      },
    });
  };

  const change = (ref: ExactTicket, patch: TicketPatch) => {
    const { pageId, ...fields } = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<TicketCard>;
    return writeInOrder(client, userId, () => editTicket(ref, patch), both(ref, (ticket, reply) => {
      if (reply) {
        if (!reply.ok) return ticket;
        const server = keepUnsent(reply.ticket);
        return { ...ticket, ...("description" in ticket ? server : cardOf(server)) };
      }
      const isEpic = (fields.type ?? ticket.type) === "EPIC";
      const open = (number: number) => cardsOf(ref.key).find((c) => c.number === number)?.status !== "DONE";
      return {
        ...ticket, ...fields,
        showOnToday: ticket.status !== "DONE" && !isEpic && (fields.showOnToday ?? ticket.showOnToday),
        color: isEpic ? fields.color ?? ticket.color : null,
        waitsOn: fields.blockedBy === undefined ? ticket.waitsOn : fields.blockedBy.filter(open),
        ...(pageId === undefined ? {} : { pageId, ...("page" in ticket ? { page: null } : {}) }),
      };
    }));
  };

  /** Without a place, a ticket changing column goes on top. Resolves true once it is saved (or there was nothing to do). */
  const move = async (ticket: ExactTicket, to: To): Promise<boolean> => {
    const ref = refFor(ticket);
    const { status, place, wontDo, fields } = to;
    const cards = cardsOf(ref.key);
    const before = find(ref);
    if (before?.status === status && !fields && (wontDo === undefined || wontDo === before.wontDo)) {
      // Done is sorted by finish time, so a place in it means nothing.
      if (place === undefined || status === "DONE") return true;
      const loaded = cards.some((c) => c.id === before.id);
      if (loaded && columnIds(placeCard(cards, before.id, status, place), status).join() === columnIds(cards, status).join()) return true;
    }
    const saving = orMessage(relocate(ref, { status, place, wontDo, fields }), { missing: GONE, failed: "Could not move the ticket. Please try again." });
    if (before) {
      const placeAgain = rememberPlace(cards, before);
      const was = fields && Object.fromEntries(Object.keys(fields).map((field) => [field, before[field as keyof LaneFields]])) as LaneFields;
      const message = wontDo ? "Closed as Won't do" : before.status === status && before.wontDo === (wontDo ?? before.wontDo) ? "Moved" : `Moved to ${STATUSES.find((s) => s.value === status)!.label}`;
      offerUndo(toast, message, async () => {
        if (!(await saving).ok) return null;
        const finished = before.doneAt && !guessed.has(before.doneAt) ? before.doneAt : undefined;
        const moveBack = (doneAt?: string) => relocate(ref, {
          status: before.status, place: placeAgain(cardsOf(ref.key)), doneAt, fields: was,
          // Only sent when it differs from what the server would do by itself.
          ...(before.status === "DONE" && (before.wontDo || status === "DONE") ? { wontDo: before.wontDo } : {}),
        });
        // A finish time the server will not take must not stop the undo.
        const back = await orMessage(moveBack(finished).then((r) => (finished && !r.ok && r.rejected === "invalid" ? moveBack() : r)), UNDO_FAILED);
        if (!back.ok) return notUndone(back);
        if (before.showOnToday && status === "DONE") {
          const onToday = await orMessage(change(ref, { showOnToday: true }), UNDO_FAILED);
          if (!onToday.ok) return notUndone(onToday);
        }
        return { message: "Moved back" };
      });
    }
    const result = await saving;
    if (!result.ok) toast(result.message);
    return result.ok;
  };

  /** Gone from the board at once. Undo brings it back to its place; a failed delete does too. */
  const remove = async (ticket: ExactTicket): Promise<boolean> => {
    const ref = refFor(ticket);
    const before = cardsOf(ref.key).find((c) => c.id === ref.id);
    const placeAgain = before ? rememberPlace(cardsOf(ref.key), before) : () => "top" as const;
    const saving = orMessage(writeInOrder(client, userId, async () => {
      const result = await removeTicket(ref);
      if (result.ok) {
        forgetTicket(ref.id);
        inBrowser((store) => markCopies(store, userId, ref.id, { gone: true }));
        markNoteDrafts(ref.id, true);
      }
      return result;
    }, {
      ref,
      card: (cards, reply) => (reply && !reply.ok ? cards : cards.filter((c) => c.id !== ref.id)),
      // The open page stays until the delete is certain.
      ticket: (current, reply) => (reply?.ok && current?.id === ref.id ? null : current),
    }), { missing: GONE, failed: "Could not delete the ticket. Please try again." });
    offerUndo(toast, `${refOf(ref)} deleted`, async () => {
      if (!(await saving).ok) return null;
      const place = placeAgain(cardsOf(ref.key));
      const back = await orMessage(writeInOrder(client, userId, () => bringBackTicket(ref), {
        ref,
        card: (cards, reply) => {
          const card = reply ? reply.ok && cardOf(keepUnsent(reply.ticket)) : before;
          return card ? putCard(cards, card, place) : cards;
        },
      }), UNDO_FAILED);
      if (!back.ok) return notUndone(back);
      inBrowser((store) => markCopies(store, userId, ref.id, { gone: false }));
      markNoteDrafts(ref.id, false);
      // The open page was set to missing by the delete.
      client.setQueryData<TicketDetail | null>(qk.ticket(userId, ref.key, ref.number), (old) => (old === null ? keepUnsent(back.ticket) : old));
      return { message: `${refOf(ref)} is back` };
    });
    const result = await saving;
    if (!result.ok) toast(result.message);
    return result.ok;
  };

  /** The cards as they will be after a change to many, in the order the server makes it. */
  const withChanges = (cards: TicketCard[], changes: BulkChange[]) => changes.reduce((now, { id, move, patch, label }) => {
    const card = now.find((c) => c.id === id);
    if (!card) return now;
    const moves = move && (move.place !== undefined || move.status !== card.status || move.wontDo !== undefined);
    const next = moves ? placeCard(now, id, move.status, move.place ?? "top", move.wontDo) : now;
    const fields = Object.fromEntries(Object.entries(patch ?? {}).filter(([, value]) => value !== undefined)) as Partial<TicketCard>;
    return next.map((c) => (c.id === id ? { ...noteGuess(card, c), ...(move?.doneAt ? { doneAt: move.doneAt } : {}), ...fields, ...(label && { labels: withLabel(card.labels, label) }) } : c));
  }, cards);

  const sendChanges = (key: string, changes: BulkChange[]) => writeInOrder(client, userId, () => editTickets(key, changes), {
    ref: { key, number: 0 },
    card: (cards, reply) => {
      if (!reply) return withChanges(cards, changes);
      if (!reply.ok) return cards;
      const saved = new Map(reply.tickets.map((t) => [t.id, keepUnsent(t)]));
      return withChanges(cards, changes).map((c) => saved.get(c.id) ?? c);
    },
  });

  /**
   * What puts tickets back as they were before `changes`: their fields, and their places from the top of each column down.
   * `stored` is what the server found and left, as this browser may not have known of a change made elsewhere.
   */
  const reversed = (key: string, before: TicketCard[], changes: BulkChange[], stored: WasChanged[]): BulkChange[] => {
    const were = new Map(before.map((card) => [card.id, card]));
    const saved = new Map(stored.map((s) => [s.id, s]));
    let now = cardsOf(key);
    return changes.map((change) => ({ change, was: were.get(change.id)! }))
      .sort((a, b) => before.indexOf(a.was) - before.indexOf(b.was))
      .map(({ change: { id, number, move, patch, label }, was: seen }) => {
        const { before: found, after } = saved.get(id)!;
        const was = { ...seen, ...found };
        const changed = [...Object.keys(patch ?? {}), ...(label ? ["labels"] : [])] as (keyof BulkFields)[];
        const fields: BulkFields = Object.fromEntries(changed.map((field) => [field, was[field]]));
        const expect: Expected = {
          ...Object.fromEntries(changed.filter((field) => field !== "color" && field !== "showOnToday").map((field) => [field, after[field]])),
          ...(move && { status: after.status, wontDo: after.wontDo }),
        };
        if (patch?.type && was.type === "EPIC") fields.color = was.color;
        if (was.showOnToday && move?.status === "DONE") fields.showOnToday = true;
        if (!move) return { id, number, patch: fields, expect };
        const place = rememberPlace(before, was)(now);
        now = placeCard(now, id, was.status, place);
        return { id, number, move: { status: was.status, place, ...(was.doneAt ? { doneAt: was.doneAt } : {}), ...(was.status === "DONE" ? { wontDo: was.wontDo } : {}) }, patch: fields, expect };
      });
  };

  /** Many tickets of one project in one save, all or none, with one Undo. Resolves true once it is saved. */
  const changeMany = async (key: string, changes: BulkChange[], message: string): Promise<boolean> => {
    if (!changes.length) return true;
    const before = cardsOf(key);
    // One that has gone meanwhile cannot be put back, and the server refuses it.
    const known = changes.filter(({ id }) => before.some((c) => c.id === id));
    const saving = orMessage(sendChanges(key, changes), { missing: "One of those tickets is no longer there", failed: "Could not save that change. Please try again." });
    offerUndo(toast, message, async () => {
      const saved = await saving;
      if (!saved.ok) return null;
      const back = await orMessage(sendChanges(key, reversed(key, before, known, saved.was)), UNDO_FAILED);
      return back.ok ? { message: "Changed back" } : notUndone(back);
    });
    const result = await saving;
    if (!result.ok) toast(result.message);
    return result.ok;
  };

  const removeMany = async (tickets: ExactTicket[]): Promise<boolean> => {
    if (!tickets.length) return true;
    const { key } = tickets[0];
    const names = tickets.map(({ id, number }) => ({ id, number }));
    const ids = new Set(names.map((t) => t.id));
    const before = cardsOf(key);
    const saving = orMessage(writeInOrder(client, userId, async () => {
      const result = await removeTickets(key, names);
      if (result.ok) {
        ids.forEach((id) => {
          forgetTicket(id);
          inBrowser((store) => markCopies(store, userId, id, { gone: true }));
          markNoteDrafts(id, true);
        });
      }
      return result;
    }, { ref: { key, number: 0 }, card: (cards, reply) => (reply && !reply.ok ? cards : cards.filter((c) => !ids.has(c.id))) }),
    { missing: "One of those tickets is no longer there", failed: "Could not delete the tickets. Please try again." });
    const count = tickets.length === 1 ? refOf(tickets[0]) : `${tickets.length} tickets`;
    offerUndo(toast, `${count} deleted`, async () => {
      if (!(await saving).ok) return null;
      const gone = before.filter((c) => ids.has(c.id));
      const back = await orMessage(writeInOrder(client, userId, () => bringBackTickets(key, names), {
        ref: { key, number: 0 },
        card: (cards, reply) => (reply && !reply.ok ? [] : reply?.ok ? reply.tickets.map(keepUnsent) : gone)
          .reduce((now, card) => putCard(now, card, rememberPlace(before, before.find((c) => c.id === card.id) ?? card)(now)), cards),
      }), UNDO_FAILED);
      if (!back.ok) return notUndone(back);
      ids.forEach((id) => {
        inBrowser((store) => markCopies(store, userId, id, { gone: false }));
        markNoteDrafts(id, false);
      });
      return { message: tickets.length === 1 ? `${count} is back` : `${count} are back` };
    });
    const result = await saving;
    if (!result.ok) toast(result.message);
    return result.ok;
  };

  /** Resolves with the saved ticket, or the sentence to show next to the form. Nothing is on the board until it is saved. */
  const add = ({ key, id }: ExactProject, input: TicketInput) => orMessage(writeInOrder(client, userId, async () => {
    const result = await addTicket({ key, id }, input);
    // Shown right away, also when a later write is still unfinished; `card` keeps it once that one settles.
    if (result.ok) client.setQueryData<TicketCard[] | null>(qk.tickets(userId, key), (cards) => cards && putCard(cards, cardOf(result.ticket), "top"));
    return result;
  }, {
    ref: { key, number: 0 },
    card: (cards, reply) => (reply?.ok ? putCard(cards, cardOf(reply.ticket), "top") : cards),
  }), { missing: "That project is no longer there", failed: "Could not add the ticket. Please try again." });

  /** Changes fields, never text or status. Says why when it is refused; resolves true once it is saved. */
  const patch = async (ticket: ExactTicket, fields: TicketPatch): Promise<boolean> => {
    const parsed = ticketPatchSchema.safeParse(fields);
    const result = parsed.success
      ? await orMessage(change(refFor(ticket), parsed.data), { missing: GONE, failed: "Could not save that change. Please try again." })
      : { ok: false as const, message: parsed.error.issues[0].message };
    if (!result.ok) toast(result.message);
    return result.ok;
  };

  /** A note is on screen once it is saved. Resolves with the sentence to show next to it when it is not. */
  const onNotes = (ticket: ExactTicket, send: (ref: ExactTicket) => ReturnType<typeof addNote>) => {
    const ref = refFor(ticket);
    return orMessage(writeInOrder(client, userId, () => send(ref), {
      ref,
      card: (cards, reply) => (reply?.ok ? cards.map((c) => (c.id === ref.id ? { ...c, noteCount: reply.ticket.noteCount } : c)) : cards),
      ticket: (current, reply) => (reply?.ok && current?.id === ref.id ? { ...current, notes: reply.ticket.notes, noteCount: reply.ticket.noteCount, history: reply.ticket.history } : current),
    }), { missing: GONE, failed: "Could not save the note. Please try again." });
  };
  const notes = {
    addNote: (ticket: ExactTicket, text: string) => onNotes(ticket, (ref) => addNote(ref, text)),
    editNote: (ticket: ExactTicket, noteId: string, input: { text: string; previous: string }) => onNotes(ticket, (ref) => editNote(ref, noteId, input)),
    removeNote: (ticket: ExactTicket, noteId: string, previous: string) => onNotes(ticket, (ref) => removeNote(ref, noteId, previous)),
  };

  /**
   * One attempt at saving a text. The caches show it at once, with the base it was typed over. After an attempt that threw,
   * they go on showing it only while a saver opened with `editText` still means to send it.
   */
  const saveText = async (
    ref: ExactTicket, field: TextField, text: string, base: { revision?: number }, send: () => Promise<TextReply | Rejected>,
  ): Promise<TextReply | Rejected> => {
    type Sent = TextReply | Rejected | { failed: unknown };
    const show = <T extends TicketCard>(ticket: T, reply?: Sent): T => {
      const isPage = "description" in ticket;
      if (!reply) return field === "description" && !isPage ? ticket : { ...ticket, [field]: text, ...(isPage ? base : {}) };
      if ("failed" in reply) return keepUnsent(ticket);
      if ("rejected" in reply) return ticket;
      const server = reply.ok ? reply.ticket : reply.latest;
      if (field !== "description") return { ...ticket, [field]: server[field] };
      return { ...ticket, steps: server.steps, ...(isPage ? { description: server.description, revision: server.revision } : {}) };
    };
    const reply = await writeInOrder<Sent>(client, userId, () => send().catch((failed: unknown) => ({ failed })), both(ref, show));
    if ("failed" in reply) throw reply.failed;
    return reply;
  };

  const forSaver = <B,>(reply: TextReply | Rejected, field: TextField, baseOf: (ticket: TicketDetail) => B): TextSaveReply<B> => {
    if ("rejected" in reply) return reply;
    return reply.ok ? { ok: true, base: baseOf(reply.ticket) } : { ok: false, latest: { text: reply.latest[field], base: baseOf(reply.latest) } };
  };

  /** `save` for a `TextSaver<number>` whose base is the ticket's revision. */
  const saveDescription = async (ticket: ExactTicket, text: string, baseRevision: number): Promise<TextSaveReply<number>> => {
    const ref = refFor(ticket);
    return forSaver(await saveText(ref, "description", text, { revision: baseRevision }, () => saveTicketDescription(ref, { text, baseRevision })), "description", (t) => t.revision);
  };

  /** `save` for a `TextSaver<string>` whose base is the stored value, which the server trims. An empty title is not sent. */
  const saveShortText = async (ticket: ExactTicket, field: "title" | "leftOff", text: string, previous: string): Promise<TextSaveReply<string>> => {
    if (field === "title" && !text.trim()) return { ok: false, rejected: "invalid" };
    const ref = refFor(ticket);
    return forSaver(await saveText(ref, field, text, {}, () => saveTicketShortText(ref, { field, text, previous })), field, (t) => t[field]);
  };

  /**
   * Starts an editor for one text of a loaded ticket: show `text`, and pass every change to `saver.edit`. Text that an
   * earlier editor has not saved comes back here with the base it was typed over, and is saved (or asked about) again.
   */
  function editText(ticket: TicketDetail, field: "description", on: OnDescription): { saver: TextSaver<number>; text: string };
  function editText(ticket: TicketDetail, field: "title" | "leftOff", on: OnText): { saver: TextSaver<string>; text: string };
  function editText(ticket: TicketDetail, field: TextField, on: OnText | OnDescription) {
    const ref = refFor(ticket);
    if (field === "description") {
      return takeOver<number>(userId, ticket, field, { ...on, base: ticket.revision, text: ticket.description, save: (text, base) => saveDescription(ref, text, base) });
    }
    return takeOver<string>(userId, ticket, field, { ...on, base: ticket[field], text: ticket[field], save: (text, base) => saveShortText(ref, field, text, base) });
  }

  return { add, move, remove, patch, changeMany, removeMany, ...notes, saveDescription, saveShortText, editText };
}

function useTicketActions() {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  const client = useQueryClient();
  const { toast } = useFern();
  return { userId, actions: useMemo(() => createTicketActions(client, userId, toast), [client, userId, toast]) };
}

/** One project's tickets, in column order (use `sortColumn` for Done). `missing` is a project that does not exist. */
export function useTickets(key: string) {
  const { userId, actions } = useTicketActions();
  const query = useQuery(ticketsQuery(userId, key));
  return {
    tickets: query.data ?? [],
    loading: query.isPending,
    // A failed background read must not hide a board that is already showing.
    error: query.isError && query.data === undefined,
    missing: query.data === null,
    add: actions.add,
    move: actions.move,
    patch: actions.patch,
    remove: actions.remove,
    changeMany: actions.changeMany,
    removeMany: actions.removeMany,
    saveShortText: actions.saveShortText,
  };
}

/** The ticket that has a code now. What is changed is named by id, so pass the ticket on screen. Start every text editor with `editText`, and show the editor's own text while it is being edited. */
export function useTicket({ key, number }: TicketRef) {
  const { userId, actions } = useTicketActions();
  const query = useQuery(ticketQuery(userId, { key, number }));
  return {
    ticket: query.data ?? null,
    loading: query.isPending,
    error: query.isError && query.data === undefined,
    missing: query.data === null,
    editText: actions.editText,
    addNote: actions.addNote,
    editNote: actions.editNote,
    removeNote: actions.removeNote,
    patch: actions.patch,
    move: actions.move,
    remove: actions.remove,
  };
}
