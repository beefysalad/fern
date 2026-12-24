"use server";

import { z } from "zod";
import {
  descriptionSaveSchema, shortTextSaveSchema, statusSchema, ticketInputSchema, ticketPatchSchema,
  type Place, type TicketCard, type TicketDetail, type TicketInput, type TicketPatch, type TicketRef, type TicketStatus,
} from "@/lib/fern/tickets";
import { answer, keySchema, refSchema, type Rejected } from "@/server/action-reply";
import { requireUser } from "@/server/session";
import {
  completeTicket, createTicket, deleteTicket, findTickets, getTicket, listTickets, listTodayTickets, moveSchema, moveTicket, patchTicket, restoreTicket,
  saveDescription, saveShortText, undoComplete, type BeforeDone, type TextReply,
} from "@/server/tickets";

const SEARCH = "Search for up to 200 characters";
const searchSchema = z.string({ error: SEARCH }).max(200, SEARCH);
const NO_UNDO = "That cannot be undone";
const beforeSchema = z.object(
  { status: statusSchema, showOnToday: z.boolean({ error: NO_UNDO }), after: z.string({ error: NO_UNDO }).nullable() },
  { error: NO_UNDO },
);

export async function fetchTickets(key: string): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await listTickets(u.id, keySchema.parse(key)) }));
}

export async function fetchTicket(ref: TicketRef): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await getTicket(u.id, refSchema.parse(ref)) }));
}

export async function addTicket(key: string, input: TicketInput): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await createTicket(u.id, keySchema.parse(key), ticketInputSchema.parse(input)) }));
}

/** `doneAt` is only for Undo, which puts back the finish time a ticket had before it left Done. */
export async function relocateTicket(ref: TicketRef, to: { status: TicketStatus; place?: Place; doneAt?: string }): Promise<{ ok: true; ticket: TicketCard } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await moveTicket(u.id, refSchema.parse(ref), moveSchema.parse(to)) }));
}

export async function editTicket(ref: TicketRef, patch: TicketPatch): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await patchTicket(u.id, refSchema.parse(ref), ticketPatchSchema.parse(patch)) }));
}

/** Not stored when the ticket's text changed since `baseRevision`: `latest` is the ticket as it now stands. */
export async function saveTicketDescription(ref: TicketRef, input: { text: string; baseRevision: number }): Promise<TextReply | Rejected> {
  const u = await requireUser();
  return answer(() => saveDescription(u.id, refSchema.parse(ref), descriptionSaveSchema.parse(input)));
}

/** Not stored when the stored value is no longer `previous`: `latest` is the ticket as it now stands. */
export async function saveTicketShortText(
  ref: TicketRef, input: { field: "title" | "leftOff"; text: string; previous: string },
): Promise<TextReply | Rejected> {
  const u = await requireUser();
  return answer(() => saveShortText(u.id, refSchema.parse(ref), shortTextSaveSchema.parse(input)));
}

export async function removeTicket(ref: TicketRef): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await deleteTicket(u.id, refSchema.parse(ref));
    return { ok: true };
  });
}

export async function bringBackTicket(ref: TicketRef): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await restoreTicket(u.id, refSchema.parse(ref)) }));
}

export async function searchTickets(q: string, key?: string): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await findTickets(u.id, searchSchema.parse(q), keySchema.optional().parse(key)) }));
}

export async function fetchTodayTickets(): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await listTodayTickets(u.id) }));
}

/** `before` is what `undoFinishTicket` needs to put the ticket back. */
export async function finishTicket(ref: TicketRef): Promise<{ ok: true; before: BeforeDone } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, before: await completeTicket(u.id, refSchema.parse(ref)) }));
}

export async function undoFinishTicket(ref: TicketRef, before: BeforeDone): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await undoComplete(u.id, refSchema.parse(ref), beforeSchema.parse(before));
    return { ok: true };
  });
}
