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
  /** The browser does not hold this text: another tab has a draft there, or storage is refused. */
  unkept: boolean;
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
  /** The stored draft as this form last wrote or loaded it. Any other one is not this form's to change. */
  private own: string | null = null;

  constructor(private readonly o: { store: DraftStore; userId: string; key: string; keys: string[] }) {
    this.view = this.load(0);
  }

  getView = (): NewTicketView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /**
   * On screen, for the first time or again. The browser says what became of the draft: another page may have written,
   * created or discarded it since. Only text that never got there stays as it is.
   */
  open(): void {
    // Still being created: showing the page again must not unlock it.
    if (this.view.busy && !this.over) return;
    if (this.over || !this.view.unkept) this.set(this.load(this.view.round + 1));
    this.over = false;
  }

  update(patch: Partial<Draft>): void {
    if (this.view.busy) return;
    const draft = { ...this.view.draft, ...patch };
    if (draft.key !== this.view.draft.key) {
      // A blocking ticket is in the same project.
      draft.fields = { ...draft.fields };
      delete draft.fields.blockedBy;
    }
    this.set({ ...this.view, draft, unkept: !this.keep(draft), needsTitle: this.view.needsTitle && !draft.title.trim(), message: "" });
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
    this.clear();
    this.over = true;
    return result.ticket;
  }

  /** Returns the undo, which gives false when a newer draft is in the way. */
  discard(): () => boolean {
    const { draft } = this.view;
    this.clear();
    this.over = true;
    // Locked rather than emptied: the text stays on screen until the next page is there.
    this.set({ ...this.view, busy: true });
    return () => {
      if (this.stored() !== null || (!this.over && !isEmpty(this.view.draft))) return false;
      writeNewDraft(this.o.store, this.o.userId, { ...draft, at: Date.now() });
      // The page may be open again already, and still empty.
      if (!this.over) this.set(this.load(this.view.round + 1));
      return true;
    };
  }

  private stored(): string | null {
    const draft = readNewDraft(this.o.store, this.o.userId);
    return draft && JSON.stringify(draft);
  }

  private isOthers(): boolean {
    const stored = this.stored();
    return stored !== null && stored !== this.own;
  }

  private clear(): void {
    if (!this.isOthers()) clearNewDraft(this.o.store, this.o.userId);
    this.own = null;
  }

  /** Whether the browser now holds this draft. */
  private keep(draft: Draft): boolean {
    if (isEmpty(draft)) {
      this.clear();
      return true;
    }
    if (this.isOthers()) return false;
    const at = Date.now();
    writeNewDraft(this.o.store, this.o.userId, { ...draft, at });
    const stored = readNewDraft(this.o.store, this.o.userId);
    this.own = stored && JSON.stringify(stored);
    return stored !== null && stored.at === at && sameText(stored, draft);
  }

  private load(round: number): NewTicketView {
    const stored = readNewDraft(this.o.store, this.o.userId);
    this.own = stored && JSON.stringify(stored);
    let draft = blank(this.o.key);
    if (stored) {
      const { key, title, description, type, status, showOnToday, fields } = stored;
      draft = { key: this.o.keys.includes(key) ? key : this.o.key, title, description, type, status, showOnToday, fields };
    }
    return { draft, restored: !!stored, busy: false, needsTitle: false, message: "", unkept: false, round };
  }

  private set(view: NewTicketView): void {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
}
