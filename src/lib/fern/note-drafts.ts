// Notes that were typed and not sent. They are kept in this tab while you look at something else, and nothing sends them by itself,
// so closing the tab and signing out ask first.
import { trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";
import { askBeforeClosing } from "./ticket-drafts";

/** `previous` is the stored note the text was typed over; empty for a new one. */
export type NoteDraft = { text: string; previous: string };
type Kept = NoteDraft & { page: OpenPage; /** Its ticket is deleted. It stays for Undo, and is not asked about. */ gone: boolean };

const drafts = new Map<string, Kept>();
const holder = {};
const ask = () => askBeforeClosing(holder, () => [...drafts.values()].some((d) => !d.gone));

export const noteDraftId = (ticketId: string, noteId = "new") => `${ticketId}:${noteId}`;

export function noteDraft(id: string): NoteDraft | null {
  const kept = drafts.get(id);
  return kept ? { text: kept.text, previous: kept.previous } : null;
}

/** Null, or only spaces, when there is nothing to lose. `ticket` is what the ticket is called. */
export function keepNoteDraft(id: string, ticket: string, text: string | null, previous = ""): void {
  const old = drafts.get(id);
  if (old) untrackOpenPage(id, old.page);
  drafts.delete(id);
  if (text !== null && text.trim()) {
    const page: OpenPage = { title: () => `${ticket} note`, hasUnsaved: () => true, flush: async () => {}, needsPerson: () => true, unstored: () => text };
    drafts.set(id, { text, previous, page, gone: false });
    trackOpenPage(id, page);
  }
  ask();
}

/** The ticket was deleted, or brought back. */
export function markNoteDrafts(ticketId: string, gone: boolean): void {
  for (const [id, draft] of drafts) {
    if (!id.startsWith(`${ticketId}:`)) continue;
    draft.gone = gone;
    if (gone) untrackOpenPage(id, draft.page);
    else trackOpenPage(id, draft.page);
  }
  ask();
}
