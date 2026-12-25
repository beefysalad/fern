import "server-only";
import { z } from "zod";
import { RefusedError } from "@/lib/fern/refused";
import { noteSchema, type ExactTicket, type TicketDetail } from "@/lib/fern/tickets";
import type { Tx } from "./ticket-order";
import { change, log, type Actor } from "./tickets";

export const noteEditSchema = z.object({ text: noteSchema, previous: z.string({ error: "The previous value must be text" }) });

const CHANGED = "That note changed since you opened it";
/** Lists go by the ticket's own time, which a changed or deleted note does not touch by itself. */
const touch = (tx: Tx, id: string) => tx.ticket.update({ where: { id }, data: { updatedAt: new Date() } });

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
    if (note.text !== previous) throw new RefusedError(CHANGED);
    await tx.ticketActivity.update({ where: { id: note.id }, data: { text, editedAt: new Date() } });
    await touch(tx, row.id);
  })).ticket;
}

/** `previous` is the text on screen, so that a newer one is never deleted unseen. */
export async function deleteTicketNote(userId: string, ref: ExactTicket, noteId: string, previous: string): Promise<TicketDetail> {
  return (await change(userId, ref, async (tx, row) => {
    const note = await ownNote(tx, row.id, noteId);
    if (note.text !== previous) throw new RefusedError(CHANGED);
    await tx.ticketActivity.delete({ where: { id: note.id } });
    await touch(tx, row.id);
  })).ticket;
}
