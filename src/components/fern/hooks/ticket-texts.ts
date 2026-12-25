// The ticket texts being edited in this tab. An editor whose ticket was left keeps saving, so the next editor of the same
// text has to take over from it rather than start beside it.
import type { DraftStore } from "@/lib/fern/page-drafts";
import { TextSaver } from "@/lib/fern/text-saver";
import type { TicketCard } from "@/lib/fern/tickets";

export type TextField = "title" | "description" | "leftOff";

type Editors = { userId: string; key: string; description?: TextSaver<number>; title?: TextSaver<string>; leftOff?: TextSaver<string> };

/** By ticket id, because a deleted project's code and numbers can be used again. */
const editors = new Map<string, Editors>();

type SaverOptions<B> = ConstructorParameters<typeof TextSaver<B>>[0];

/**
 * Starts a saver for one text of a ticket, over `options.base` and `options.text` from the server. When an earlier saver
 * still holds unsaved text, the new one goes on with that text and the base it was typed over, and the earlier one stops.
 */
export function takeOver<B extends string | number>(
  userId: string, ticket: TicketCard, field: TextField, options: SaverOptions<B>,
): { saver: TextSaver<B>; text: string } {
  const open = editors.get(ticket.id) ?? { userId, key: ticket.key };
  const slots = open as Partial<Record<TextField, TextSaver<B>>>;
  const left = slots[field]?.handOver();
  const saver = new TextSaver<B>(left ? { ...options, base: left.base, text: left.stored, unsaved: left } : options);
  slots[field] = saver;
  editors.set(ticket.id, open);
  return { saver, text: left?.text ?? options.text };
}

/** Does something with the copies this browser keeps, where there is a browser. */
export function inBrowser(work: (store: DraftStore) => void): void {
  let store: DraftStore;
  try {
    if (typeof localStorage === "undefined") return;
    store = localStorage;
  } catch { return; } // The browser blocks it: nothing is kept there.
  work(store);
}

/** Stops the savers of a deleted ticket. */
export function forgetTicket(id: string): void {
  const open = editors.get(id);
  for (const saver of [open?.title, open?.description, open?.leftOff]) saver?.dispose();
  editors.delete(id);
}

/** Stops the savers of a deleted project's tickets. */
export function forgetProject(userId: string, key: string): void {
  for (const [id, open] of editors) if (open.userId === userId && open.key === key) forgetTicket(id);
}

/**
 * The server's ticket with the text that is still on its way there laid over it. A description comes with the revision it
 * was typed over, never the server's, so that saving over it is noticed. Text waiting for the person is left out.
 */
export function keepUnsent<T extends TicketCard>(ticket: T): T {
  const open = editors.get(ticket.id);
  if (!open) return ticket;
  const coming = <B,>(saver?: TextSaver<B>) => (saver && !saver.needsPerson ? saver.unsaved : null);
  const [title, leftOff, description] = [coming(open.title), coming(open.leftOff), coming(open.description)];
  return {
    ...ticket,
    ...(title?.text.trim() ? { title: title.text } : {}),
    ...(leftOff ? { leftOff: leftOff.text } : {}),
    ...(description && "description" in ticket && ticket.description !== description.text ? { description: description.text, revision: description.base } : {}),
  };
}
