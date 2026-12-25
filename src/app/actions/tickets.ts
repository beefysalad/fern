"use server";

import { z } from "zod";
import {
  descriptionSaveSchema, noteSchema, shortTextSaveSchema, statusSchema, ticketInputSchema, ticketPatchSchema,
  type BulkChange, type ExactProject, type ExactTicket, type LaneFields, type Place, type TicketCard, type TicketDetail, type TicketInput, type TicketName, type TicketPatch, type TicketRef, type TicketStatus, type WasChanged,
} from "@/lib/fern/tickets";
import { answer, exactProjectSchema, exactTicketSchema, keySchema, refSchema, type Rejected } from "@/server/action-reply";
import { changesSchema, changeTickets, deleteTickets, namesSchema, restoreTickets, undoChanges, wasSchema } from "@/server/ticket-bulk";
import { addTicketNote, deleteTicketNote, editTicketNote, noteEditSchema } from "@/server/ticket-notes";
import { requireUser } from "@/server/session";
import {
  completeTicket, createTicket, deleteTicket, findTickets, getTicket, listDoingTickets, listTickets, listTodayTickets, moveSchema, moveTicket, patchTicket, restoreTicket,
  saveDescription, saveShortText, undoComplete, type BeforeDone, type TextReply,
} from "@/server/tickets";

const SEARCH = "Search for up to 200 characters";
const searchSchema = z.string({ error: SEARCH }).max(200, SEARCH);
const noteIdSchema = z.string({ error: "That is not a note" }).max(100, "That is not a note");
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

export async function addTicket(project: ExactProject, input: TicketInput): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    const { key, id } = exactProjectSchema.parse(project);
    return { ok: true, ticket: await createTicket(u.id, key, ticketInputSchema.parse(input), undefined, id) };
  });
}

export async function relocateTicket(ref: ExactTicket, to: { status: TicketStatus; place?: Place; wontDo?: boolean; fields?: LaneFields }): Promise<{ ok: true; ticket: TicketCard; was: WasChanged } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ...await moveTicket(u.id, exactTicketSchema.parse(ref), moveSchema.parse(to)) }));
}

export async function editTicket(ref: ExactTicket, patch: TicketPatch): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await patchTicket(u.id, exactTicketSchema.parse(ref), ticketPatchSchema.parse(patch)) }));
}

/** Up to 200 tickets of a project, all or none. */
export async function editTickets(key: string, changes: BulkChange[]): Promise<{ ok: true; tickets: TicketCard[]; was: WasChanged[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ...await changeTickets(u.id, keySchema.parse(key), changesSchema.parse(changes)) }));
}

/** `was` is what the change said it did. Refused when one of the tickets was changed since. */
export async function undoTickets(key: string, was: WasChanged[]): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await undoChanges(u.id, keySchema.parse(key), wasSchema.parse(was)) }));
}

export async function removeTickets(key: string, tickets: TicketName[]): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await deleteTickets(u.id, keySchema.parse(key), namesSchema.parse(tickets));
    return { ok: true };
  });
}

export async function bringBackTickets(key: string, tickets: TicketName[]): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await restoreTickets(u.id, keySchema.parse(key), namesSchema.parse(tickets)) }));
}

/** Not stored when the ticket's text changed since `baseRevision`: `latest` is the ticket as it now stands. */
export async function saveTicketDescription(ref: ExactTicket, input: { text: string; baseRevision: number }): Promise<TextReply | Rejected> {
  const u = await requireUser();
  return answer(() => saveDescription(u.id, exactTicketSchema.parse(ref), descriptionSaveSchema.parse(input)));
}

/** Not stored when the stored value is no longer `previous`: `latest` is the ticket as it now stands. */
export async function saveTicketShortText(
  ref: ExactTicket, input: { field: "title" | "leftOff"; text: string; previous: string },
): Promise<TextReply | Rejected> {
  const u = await requireUser();
  return answer(() => saveShortText(u.id, exactTicketSchema.parse(ref), shortTextSaveSchema.parse(input)));
}

export async function addNote(ref: ExactTicket, text: string): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await addTicketNote(u.id, exactTicketSchema.parse(ref), noteSchema.parse(text), { kind: "OWNER" }) }));
}

/** Refused when the note is no longer `previous`, or is not one the person wrote. */
export async function editNote(ref: ExactTicket, noteId: string, input: { text: string; previous: string }): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await editTicketNote(u.id, exactTicketSchema.parse(ref), noteIdSchema.parse(noteId), noteEditSchema.parse(input)) }));
}

export async function removeNote(ref: ExactTicket, noteId: string, previous: string): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await deleteTicketNote(u.id, exactTicketSchema.parse(ref), noteIdSchema.parse(noteId), noteEditSchema.shape.previous.parse(previous)) }));
}

export async function removeTicket(ref: ExactTicket): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await deleteTicket(u.id, exactTicketSchema.parse(ref));
    return { ok: true };
  });
}

export async function bringBackTicket(ref: ExactTicket): Promise<{ ok: true; ticket: TicketDetail } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, ticket: await restoreTicket(u.id, exactTicketSchema.parse(ref)) }));
}

export async function searchTickets(q: string, key?: string): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await findTickets(u.id, searchSchema.parse(q), keySchema.optional().parse(key)) }));
}

export async function fetchTodayTickets(): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await listTodayTickets(u.id) }));
}

export async function fetchDoingTickets(): Promise<{ ok: true; tickets: TicketCard[] } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, tickets: await listDoingTickets(u.id) }));
}

/** `before` is what `undoFinishTicket` needs to put the ticket back. */
export async function finishTicket(ref: ExactTicket): Promise<{ ok: true; before: BeforeDone } | Rejected> {
  const u = await requireUser();
  return answer(async () => ({ ok: true, before: await completeTicket(u.id, exactTicketSchema.parse(ref)) }));
}

export async function undoFinishTicket(ref: ExactTicket, before: BeforeDone): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  return answer(async () => {
    await undoComplete(u.id, exactTicketSchema.parse(ref), beforeSchema.parse(before));
    return { ok: true };
  });
}
