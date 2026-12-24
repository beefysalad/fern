// A ticket being written that does not exist yet: its draft in this browser, and creating it exactly once.
import { trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";
import type { DraftStore } from "./page-drafts";
import { clearNewDraft, hasSignedOut, readNewDraft, writeNewDraft, type NewTicketDraft } from "./ticket-drafts";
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
/** Without the blocking ticket, which is one of the project the draft was in. */
const withoutBlocker = (fields: Draft["fields"]): Draft["fields"] => {
  const rest = { ...fields };
  delete rest.blockedBy;
  return rest;
};
const isEmpty = (draft: Draft) => !draft.title.trim() && !draft.description.trim() && !Object.keys(draft.fields).length;
const sameText = (a: Draft, b: Draft) => a.title === b.title && a.description === b.description;

const OTHER_DRAFT = "Not kept: your browser already holds another draft. Create this ticket, or finish or discard the other draft and try again.";
const REFUSED = "Not kept: your browser would not store it. Create the ticket, or copy your text somewhere safe.";

type Options = { store: DraftStore; userId: string; key: string; keys: string[] };

const OPEN_AS = "ticket:new";

/** Forms whose text is nowhere else. Next may drop the page of one that is hidden, so they are held here. */
const unkeptForms = new Set<NewTicketForm>();
const warn = (e: BeforeUnloadEvent) => { if (!hasSignedOut()) e.preventDefault(); };

/** The form for a New ticket page: one that still has text the browser does not hold, or else a new one. */
export function openNewTicket(options: Options): NewTicketForm {
  return [...unkeptForms].find((form) => form.userId === options.userId && !form.getView().busy) ?? new NewTicketForm(options);
}

export class NewTicketForm {
  private view: NewTicketView;
  private readonly listeners = new Set<() => void>();
  /** The ticket was created, or the draft discarded: what is in memory is over. */
  private over = true;
  /** The stored draft as this form last wrote or loaded it. Any other one is not this form's to change. */
  private own: string | null = null;

  /** What sign-out has to ask about while the browser does not hold the text. */
  private readonly page: OpenPage = {
    title: () => this.view.draft.title.trim() || "New ticket",
    hasUnsaved: () => this.view.unkept,
    flush: async () => {},
    needsPerson: () => true,
    unstored: () => JSON.stringify(this.view.draft),
  };

  constructor(private readonly o: Options) {
    this.view = this.load(0, o.key);
  }

  get userId(): string { return this.o.userId; }

  getView = (): NewTicketView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /**
   * On screen in the page of project `key`, for the first time or again. The browser says what became of the draft: another page may have written,
   * created or discarded it since. Only text that never got there stays as it is.
   */
  open(key: string): void {
    // Still being created: showing the page again must not unlock it.
    if (this.view.busy && !this.over) return;
    if (this.over || !this.view.unkept) this.set(this.load(this.view.round + 1, key));
    this.over = false;
  }

  update(patch: Partial<Draft>): void {
    if (this.view.busy) return;
    const draft = { ...this.view.draft, ...patch };
    if (draft.key !== this.view.draft.key) draft.fields = withoutBlocker(draft.fields);
    this.set({ ...this.view, draft, unkept: !this.keep(draft), needsTitle: this.view.needsTitle && !draft.title.trim(), message: "" });
  }

  /** Before leaving the form: whether the browser holds the draft, trying once more if it did not. The message says why not. */
  retryKeep(): boolean {
    if (!this.view.unkept) return true;
    const unkept = !this.keep(this.view.draft);
    this.set({ ...this.view, unkept, message: !unkept ? "" : this.isOthers() ? OTHER_DRAFT : REFUSED });
    return !unkept;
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
    this.set({ ...this.view, unkept: false });
    return result.ticket;
  }

  /** Returns the undo, which gives false when another draft is in the way. */
  discard(): () => boolean {
    const { draft, unkept } = this.view;
    this.clear();
    this.over = true;
    // Locked rather than emptied: the text stays on screen until the next page is there.
    this.set({ ...this.view, busy: true, unkept: false });
    return () => {
      // One that was never stored only needs the form to be free.
      if ((!unkept && this.stored() !== null) || (!this.over && !isEmpty(this.view.draft))) return false;
      this.over = false;
      this.set({ draft, restored: true, busy: false, needsTitle: false, message: "", unkept: !this.keep(draft), round: this.view.round + 1 });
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

  private load(round: number, page: string): NewTicketView {
    const stored = readNewDraft(this.o.store, this.o.userId);
    this.own = stored && JSON.stringify(stored);
    let draft = blank(page);
    if (stored) {
      const { key, title, description, type, status, showOnToday, fields } = stored;
      const there = this.o.keys.includes(key);
      draft = { key: there ? key : page, title, description, type, status, showOnToday, fields: there ? fields : withoutBlocker(fields) };
    }
    return { draft, restored: !!stored, busy: false, needsTitle: false, message: "", unkept: false, round };
  }

  private set(view: NewTicketView): void {
    this.view = view;
    if (view.unkept) {
      unkeptForms.add(this);
      trackOpenPage(OPEN_AS, this.page);
    } else {
      unkeptForms.delete(this);
      untrackOpenPage(OPEN_AS, this.page);
    }
    if (typeof window !== "undefined") {
      if (unkeptForms.size) window.addEventListener("beforeunload", warn);
      else window.removeEventListener("beforeunload", warn);
    }
    this.listeners.forEach((listener) => listener());
  }
}
