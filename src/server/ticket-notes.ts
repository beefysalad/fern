import "server-only";
import { z } from "zod";
import { RefusedError } from "@/lib/fern/refused";
import { noteSchema, type ExactTicket, type TicketDetail } from "@/lib/fern/tickets";
import type { Tx } from "./ticket-order";
import { change, log, type Actor } from "./tickets";

export const noteEditSchema = z.object({ text: noteSchema, previous: z.string({ error: "The previous value must be text" }) });

export async function addTicketNote(userId: string, ref: ExactTicket, text: string, actor: Actor): Promise<TicketDetail> {
  const note = noteSchema.parse(text);
  return (await change(userId, ref, async (tx, row) => { await log(tx, row.id, actor, note, "NOTE"); })).ticket;
}

/** Only the owner's own notes change. What assistants wrote and the history stay as they were. */
async function ownNote(tx: Tx, ticketId: string, id: string) {
  const note = await tx.ticketActivity.findFirst({ where: { id, ticketId, kind: "NOTE", actor: "OWNER" }, select: { id: true, text: true } });
  if (!note) throw new RefusedError("That note cannot be changed");
  return note;
}

export async function editTicketNote(userId: string, ref: ExactTicket, noteId: string, input: { text: string; previous: string }): Promise<TicketDetail> {
  const { text, previous } = noteEditSchema.parse(input);
  return (await change(userId, ref, async (tx, row) => {
    const note = await ownNote(tx, row.id, noteId);
    // A retry whose first answer was lost finds its own text.
    if (note.text === text) return;
    if (note.text !== previous) throw new RefusedError("That note changed since you opened it");
    await tx.ticketActivity.update({ where: { id: note.id }, data: { text, editedAt: new Date() } });
  })).ticket;
}

export async function deleteTicketNote(userId: string, ref: ExactTicket, noteId: string): Promise<TicketDetail> {
  return (await change(userId, ref, async (tx, row) => {
    const note = await ownNote(tx, row.id, noteId);
    await tx.ticketActivity.delete({ where: { id: note.id } });
  })).ticket;
}
