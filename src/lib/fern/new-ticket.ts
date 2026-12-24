// A ticket being written that does not exist yet: its draft in this browser, and creating it exactly once.
import type { DraftStore } from "./page-drafts";
import { clearNewDraft, readNewDraft, writeNewDraft, type NewTicketDraft } from "./ticket-drafts";
import type { TicketInput, TicketRef } from "./tickets";

type Draft = Omit<NewTicketDraft, "at">;
type Added = { ok: true; ticket: TicketRef } | { ok: false; message: string };

export type NewTicketView = {
  draft: Draft;
  /** The draft was written earlier. */
  restored: boolean;
  busy: boolean;
  /** Create was pressed without a title. */
  needsTitle: boolean;
  message: string;
  /** Goes up when another draft takes the place of this one, so that fields start afresh. */
  round: number;
};

const blank = (key: string): Draft => ({ key, title: "", description: "", type: "BUG", status: "BACKLOG", showOnToday: false, fields: {} });
const isEmpty = (draft: Draft) => !draft.title.trim() && !draft.description.trim() && !Object.keys(draft.fields).length;
const sameText = (a: Draft, b: Draft) => a.title === b.title && a.description === b.description;

export class NewTicketForm {
  private view: NewTicketView;
  private readonly listeners = new Set<() => void>();
  /** The ticket was created, or the draft discarded: what is in memory is over. */
  private over = true;
  /** The browser held the draft when the page was left, so it says what became of it. */
  private kept = false;

  constructor(private readonly o: { store: DraftStore; userId: string; key: string; keys: string[] }) {
    this.view = this.load(0);
  }

  getView = (): NewTicketView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** On screen, for the first time or again: another tab or page may have created or changed the draft since. */
  open(): void {
    // Still being created: showing the page again must not unlock it.
    if (this.view.busy && !this.over) return;
    if (this.over || this.kept) this.set(this.load(this.view.round + 1));
    this.over = false;
  }

  leave(): void {
    this.kept = readNewDraft(this.o.store, this.o.userId) !== null;
  }

  update(patch: Partial<Draft>): void {
    if (this.view.busy) return;
    const draft = { ...this.view.draft, ...patch };
    if (draft.key !== this.view.draft.key) {
      // A blocking ticket is in the same project.
      draft.fields = { ...draft.fields };
      delete draft.fields.blockedBy;
    }
    if (isEmpty(draft)) clearNewDraft(this.o.store, this.o.userId);
    else writeNewDraft(this.o.store, this.o.userId, { ...draft, at: Date.now() });
    this.set({ ...this.view, draft, needsTitle: this.view.needsTitle && !draft.title.trim(), message: "" });
  }

  /** The new ticket, or null when nothing was created by this call. Stays busy afterwards, until the page is opened again. */
  async create(add: (key: string, input: TicketInput) => Promise<Added>): Promise<TicketRef | null> {
    if (this.view.busy) return null;
    const { draft } = this.view;
    if (!draft.title.trim()) {
      this.set({ ...this.view, needsTitle: true });
      return null;
    }
    this.set({ ...this.view, busy: true, message: "" });
    const { key, fields, ...rest } = draft;
    const result = await add(key, { ...rest, ...fields });
    if (!result.ok) {
      this.set({ ...this.view, busy: false, message: result.message });
      return null;
    }
    const stored = readNewDraft(this.o.store, this.o.userId);
    if (stored && sameText(stored, draft)) clearNewDraft(this.o.store, this.o.userId);
    this.over = true;
    return result.ticket;
  }

  /** Returns the undo. */
  discard(): () => void {
    const { draft } = this.view;
    clearNewDraft(this.o.store, this.o.userId);
    this.over = true;
    // Locked rather than emptied: the text stays on screen until the next page is there.
    this.set({ ...this.view, busy: true });
    return () => writeNewDraft(this.o.store, this.o.userId, { ...draft, at: Date.now() });
  }

  private load(round: number): NewTicketView {
    const stored = readNewDraft(this.o.store, this.o.userId);
    let draft = blank(this.o.key);
    if (stored) {
      const { key, title, description, type, status, showOnToday, fields } = stored;
      draft = { key: this.o.keys.includes(key) ? key : this.o.key, title, description, type, status, showOnToday, fields };
    }
    return { draft, restored: !!stored, busy: false, needsTitle: false, message: "", round };
  }

  private set(view: NewTicketView): void {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
}
