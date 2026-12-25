// Notes that were typed and not sent. They are kept in this tab while you look at something else, and nothing sends them by itself,
// so closing the tab and signing out ask first.
import { trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";
import { askBeforeClosing } from "./ticket-drafts";

const drafts = new Map<string, { text: string; page: OpenPage }>();
const holder = {};

export const noteDraft = (id: string): string | null => drafts.get(id)?.text ?? null;

/** Null, or only spaces, when there is nothing to lose. `ticket` is what the ticket is called. */
export function keepNoteDraft(id: string, ticket: string, text: string | null): void {
  const old = drafts.get(id);
  if (old) untrackOpenPage(id, old.page);
  drafts.delete(id);
  if (text !== null && text.trim()) {
    const page: OpenPage = { title: () => `${ticket} note`, hasUnsaved: () => true, flush: async () => {}, needsPerson: () => true, unstored: () => text };
    drafts.set(id, { text, page });
    trackOpenPage(id, page);
  }
  askBeforeClosing(holder, () => drafts.size > 0);
}

/** The ticket is deleted, and its unsent notes with it. */
export function dropNoteDrafts(ticketId: string): void {
  for (const id of [...drafts.keys()]) if (id.startsWith(ticketId + ":")) keepNoteDraft(id, "", null);
}

export const noteDraftId = (ticketId: string, noteId = "new") => `${ticketId}:${noteId}`;
