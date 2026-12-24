// The texts of one open ticket: what is on screen, its saves, its copies in this browser, and what sign-out has to know.
// The ticket page only draws `getView()` and passes on what the person does.
import { trackOpenPage, untrackOpenPage, type OpenPage } from "./open-pages";
import type { DraftStore } from "./page-drafts";
import { openText, type TextSaver, type TextStatus } from "./text-saver";
import { askBeforeClosing, clearCopy, clearSeenCopy, findCopies, writeCopy, type TextCopy } from "./ticket-drafts";
import { mergeTicks } from "./ticket-markdown";
import { TEMPLATES, TICKET_LIMITS, type TicketType } from "./tickets";

type Field = TextCopy["field"];

/** A text, and what the server compares to know that text is still the stored one. The two always come from the same place. */
type Typed<B> = { text: string; base: B };

export type TicketTexts = { title: string; description: string; leftOff: string; revision: number };
export type StoredTexts = { title: Typed<string>; description: Typed<number>; leftOff: Typed<string> };

/** The only place a ticket is turned into texts with their bases. */
export const textsOf = (ticket: TicketTexts): StoredTexts => ({
  title: { text: ticket.title, base: ticket.title },
  description: { text: ticket.description, base: ticket.revision },
  leftOff: { text: ticket.leftOff, base: ticket.leftOff },
});

export type TextView = {
  text: string;
  status: TextStatus;
  /** Something typed is not on the server yet. */
  unsaved: boolean;
  /** The newer text, while the person has to choose between it and theirs. */
  latest: string | null;
  /** Why the text cannot be saved as it is, when that is known. */
  message: string | null;
  /** An emptied title. It is not saved. */
  blank: boolean;
};

const LIMITS: Record<Field, [label: string, max: number]> = {
  title: ["A title", TICKET_LIMITS.title],
  description: ["A description", TICKET_LIMITS.description],
  leftOff: ["Where you left off", TICKET_LIMITS.leftOff],
};

/** Said while typing. A text far over the limit fails on the way to the server, which then has no chance to say why. */
function problemWith(field: Field, text: string): string | null {
  const [label, max] = LIMITS[field];
  return (field === "description" ? text : text.trim()).length > max ? `${label} is at most ${max} characters` : null;
}

type OnText = { onStatus: (status: TextStatus) => void; onText: (text: string) => void };
type Started<B> = { saver: TextSaver<B>; text: string };

type TextOptions<B> = {
  field: Field;
  stored: Typed<B>;
  /** Starts saving over a stored text. */
  start: (stored: Typed<B>, on: OnText) => Started<B>;
  isNewer: (incoming: B, known: B) => boolean;
  baseOf: (copy: TextCopy) => B;
  trackAs: string;
  title: () => string;
  /** Writes this tab's browser copy. False when the browser would not take it. */
  keep: (copy: Omit<TextCopy, "projectKey">) => boolean;
  /** Removes this tab's copy. */
  drop: () => void;
  /** Removes the copies that were brought back here, and offers what their tabs typed since. */
  dropBroughtBack: (offers: Offer[]) => void;
  onChange: () => void;
};

class TicketText<B extends string | number> {
  view!: TextView;
  private text: string;
  private saver!: TextSaver<B>;
  private page!: OpenPage;
  /** The stored text that what is on screen was typed over. */
  private known!: Typed<B>;
  /** The text last given to the saver, until it is saved. */
  private held: string | null = null;
  /** Copies of other tabs that were brought back here. They go when this text is saved. */
  private broughtBack: Offer[] = [];
  /** The browser holds a copy of what is unsaved. */
  private stored = true;
  private status: TextStatus = "saved";
  private shown = false;

  constructor(private readonly o: TextOptions<B>) {
    this.text = o.stored.text;
    this.start(o.stored);
    this.draw();
  }

  edit(text: string): void {
    this.text = text;
    // An emptied title is not text to keep: whatever was still going out goes back to the title the ticket has.
    if (!this.isBlank()) this.hand(text);
    else if (this.saver.hasUnsaved) this.hand(this.fallback());
    this.changed();
  }

  /** Puts the old title back where it was left empty. */
  fillBlank(): void {
    if (!this.isBlank()) return;
    this.text = this.fallback();
    this.changed();
  }

  /** The ticket was read again. Shown only when nothing typed here is unsaved; otherwise the next save finds out. */
  sync(stored: Typed<B>): void {
    if (this.held !== null || !this.o.isNewer(stored.base, this.known.base)) return;
    const blank = this.isBlank();
    this.start(stored);
    if (!blank) this.text = stored.text;
    this.changed();
  }

  /** Settles a conflict: "mine" saves over the newer text, "latest" shows it instead of what was typed. */
  resolve(choice: "mine" | "latest"): void {
    this.saver.resolve(choice);
    this.changed();
  }

  /** Goes on from a copy as if it had just been typed, over the version it was typed over. False while this text is unsaved itself. */
  async bringBack(tabId: string, copy: TextCopy): Promise<boolean> {
    await this.saver.flush();
    if (this.held !== null) return false;
    const base = this.o.baseOf(copy);
    if (base !== this.known.base) this.start({ text: copy.baseText, base });
    this.broughtBack.push({ tabId, copy });
    this.text = copy.text;
    this.hand(copy.text);
    this.changed();
    void this.saver.flush();
    return true;
  }

  /**
   * Whether a copy holds nothing to offer: it was brought back already, or it says what is on screen or stored. It then
   * goes with the next save, which for a copy of the stored text is one more save of that text.
   */
  covers(tabId: string, copy: TextCopy): boolean {
    if (this.broughtBack.some((b) => b.tabId === tabId && b.copy.text === copy.text)) return true;
    const plain = (text: string) => (this.o.field === "description" ? text : text.trim());
    const text = this.held ?? this.known.text;
    if (plain(copy.text) !== plain(text)) return plain(copy.text) === plain(this.known.text);
    this.broughtBack.push({ tabId, copy });
    if (this.held === null) {
      this.hand(text);
      void this.saver.flush();
    }
    return true;
  }

  /** Sends text again that was refused because the ticket was gone. */
  resend(): void {
    if (this.held === null || (this.saver.hasUnsaved && this.status !== "missing")) return;
    this.hand(this.held);
    void this.saver.flush();
    this.changed();
  }

  flush(): Promise<void> { return this.saver.flush(); }

  show(): void {
    this.shown = true;
    trackOpenPage(this.o.trackAs, this.page);
    // Deleting a ticket stops its savers. When it was brought back, its text is sent after all.
    if (!this.saver.hasUnsaved) this.resend();
  }

  /** Sends what is waiting. Sign-out keeps knowing about this text for as long as it is unsaved. */
  leave(): void {
    this.shown = false;
    this.fillBlank();
    void this.saver.flush();
    this.letGo();
  }

  /** Unsaved text that closing the tab would lose. */
  get onlyInTab(): boolean { return this.saver.hasUnsaved && !this.stored; }

  private isBlank = () => this.o.field === "title" && !this.text.trim();
  private fallback = () => this.saver.latest ?? this.known.text;

  /** A new stored text needs a new saver. Only ever called while the old one has nothing unsaved. */
  private start(stored: Typed<B>): void {
    if (this.shown) untrackOpenPage(this.o.trackAs, this.page);
    this.known = stored;
    const { saver, text } = this.o.start(stored, {
      onStatus: (status) => this.onStatus(status),
      onText: (next) => {
        this.text = next;
        this.held = next;
        this.keepCopy();
        this.changed();
      },
    });
    this.saver = saver;
    this.page = openText(this.o.title, saver, () => this.stored);
    if (this.shown) trackOpenPage(this.o.trackAs, this.page);
    if (!saver.hasUnsaved) return;
    // It took over text an earlier editor had not saved.
    this.text = text;
    this.held = text;
    this.keepCopy();
  }

  private hand(text: string): void {
    this.held = text;
    this.saver.edit(text);
    if (!this.saver.hasUnsaved) {
      // This saver was stopped with the ticket, which is here again.
      this.start(this.known);
      this.saver.edit(text);
    }
    this.keepCopy();
  }

  /** Keeps the unsaved text in the browser, with the stored text it is over now. */
  private keepCopy(): void {
    const unsaved = this.saver.unsaved;
    if (!unsaved) return;
    const { text, base, stored } = unsaved;
    // A short text is its own base, as the server stored it.
    this.known = { text: typeof base === "string" ? base : stored, base };
    this.stored = this.o.keep({ field: this.o.field, text, baseText: this.known.text, baseRevision: typeof base === "number" ? base : null, at: Date.now() });
  }

  private onStatus(status: TextStatus): void {
    this.status = status;
    if (status !== "saved") {
      this.keepCopy();
    } else if (this.held !== null) {
      const { base } = this.saver;
      this.known = { text: typeof base === "string" ? base : this.held, base };
      this.held = null;
      this.o.drop();
      if (this.broughtBack.length) this.o.dropBroughtBack(this.broughtBack.splice(0));
    }
    if (!this.shown) this.letGo();
    this.changed();
  }

  private letGo(): void {
    if (!this.saver.hasUnsaved) untrackOpenPage(this.o.trackAs, this.page);
  }

  private draw(): void {
    const unsaved = this.held !== null;
    this.view = {
      text: this.text, unsaved, latest: this.saver.latest, message: problemWith(this.o.field, this.text), blank: this.isBlank(),
      status: unsaved && this.status === "saved" ? "saving" : this.status,
    };
  }

  private changed(): void {
    this.draw();
    this.o.onChange();
  }
}

/** Unsaved text of an earlier visit or another tab. */
export type Offer = { tabId: string; copy: TextCopy };

export type EditorView = Record<Field, TextView> & {
  /** The worst of the three. */
  status: TextStatus;
  unsaved: boolean;
  offers: Offer[];
};

export type EditorOptions = {
  store: DraftStore;
  userId: string;
  ticketId: string;
  projectKey: string;
  /** Names the ticket to the person when it has no title. */
  name: string;
  ticket: TicketTexts;
  /** Start one saver each, over exactly the text and base given. */
  startDescription: (stored: Typed<number>, on: OnText & { merge: typeof mergeTicks }) => Started<number>;
  startShortText: (field: "title" | "leftOff", stored: Typed<string>, on: OnText) => Started<string>;
};

const WORST: TextStatus[] = ["conflict", "missing", "invalid", "retrying", "saving", "saved"];

/** Editors on screen, and those left while something was still unsaved. Opening the ticket again takes over the one here. */
const editors = new Map<string, TicketEditor>();
const editorKey = (o: Pick<EditorOptions, "userId" | "ticketId">) => `${o.userId}.${o.ticketId}`;

export class TicketEditor {
  readonly title: TicketText<string>;
  readonly description: TicketText<number>;
  readonly leftOff: TicketText<string>;
  private offers: Offer[] = [];
  private shown = false;
  private view!: EditorView;
  private readonly listeners = new Set<() => void>();
  private readonly tabId = crypto.randomUUID();
  private readonly seen = new WeakSet<TicketTexts>();

  constructor(private readonly o: EditorOptions) {
    const { store, userId, ticketId } = o;
    const texts = textsOf(o.ticket);
    this.seen.add(o.ticket);
    const shared = (field: Field) => ({
      field,
      trackAs: `ticket:${ticketId}`,
      title: () => this.title.view.text.trim() || o.name,
      keep: (copy: Omit<TextCopy, "projectKey">) => writeCopy(store, userId, ticketId, this.tabId, { ...copy, projectKey: o.projectKey }),
      drop: () => clearCopy(store, userId, ticketId, this.tabId, field),
      dropBroughtBack: (offers: Offer[]) => { if (!offers.map((offer) => this.dropSeen(offer)).every(Boolean) && this.shown) this.findOffers(); },
      onChange: () => this.changed(),
    });
    const short = (field: "title" | "leftOff") => new TicketText<string>({
      ...shared(field),
      stored: texts[field],
      start: (stored, on) => o.startShortText(field, stored, on),
      // The caches show a short text as it was typed, before the server has trimmed it.
      isNewer: (incoming, known) => incoming.trim() !== known,
      baseOf: (copy) => copy.baseText,
    });
    this.title = short("title");
    this.leftOff = short("leftOff");
    this.description = new TicketText<number>({
      ...shared("description"),
      stored: texts.description,
      start: (stored, on) => o.startDescription(stored, { ...on, merge: mergeTicks }),
      isNewer: (incoming, known) => incoming > known,
      // No ticket has revision -1, so a copy without one is always compared.
      baseOf: (copy) => copy.baseRevision ?? -1,
    });
    this.draw();
  }

  getView = (): EditorView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** On screen, for the first time or again. */
  show(): void {
    this.shown = true;
    editors.set(editorKey(this.o), this);
    for (const text of this.texts()) text.show();
    this.findOffers();
  }

  /** Off screen, for now or for good. */
  leave(): void {
    this.shown = false;
    for (const text of this.texts()) text.leave();
    this.letGo();
  }

  /**
   * The ticket as it was read or changed. Each one counts once: a title or left off has no revision to tell its age, and
   * one that was here before the last save is older than what that save stored.
   */
  sync(ticket: TicketTexts): void {
    if (this.seen.has(ticket)) return;
    this.seen.add(ticket);
    const stored = textsOf(ticket);
    this.title.sync(stored.title);
    this.description.sync(stored.description);
    this.leftOff.sync(stored.leftOff);
  }

  async flush(): Promise<void> {
    await Promise.all(this.texts().map((text) => text.flush()));
  }

  /** The person moved on from a text: no need to wait for a pause in typing. */
  blur(): void {
    this.title.fillBlank();
    void this.flush();
  }

  resend(): void {
    for (const text of this.texts()) text.resend();
  }

  async bringBack(offer: Offer): Promise<boolean> {
    const taken = await this[offer.copy.field].bringBack(offer.tabId, offer.copy);
    if (taken) this.withdraw(offer);
    return taken;
  }

  /** Only the text that was offered goes. What its tab typed since is offered in its place. */
  discard(offer: Offer): void {
    if (this.dropSeen(offer)) this.withdraw(offer);
    else this.findOffers();
  }

  private texts = () => [this.title, this.description, this.leftOff] as const;

  private dropSeen = ({ tabId, copy }: Offer) => clearSeenCopy(this.o.store, this.o.userId, this.o.ticketId, tabId, copy);

  private findOffers(): void {
    const { store, userId, ticketId } = this.o;
    this.offers = findCopies(store, userId, ticketId, this.tabId).filter(({ tabId, copy }) => !this[copy.field].covers(tabId, copy));
    this.changed();
  }

  private withdraw(offer: Offer): void {
    this.offers = this.offers.filter((o) => o !== offer);
    this.changed();
  }

  private letGo(): void {
    const key = editorKey(this.o);
    if (!this.shown && !this.view.unsaved && editors.get(key) === this) editors.delete(key);
  }

  private draw(): void {
    const { title, description, leftOff } = this;
    const views = [title.view, description.view, leftOff.view];
    this.view = {
      title: title.view, description: description.view, leftOff: leftOff.view, offers: this.offers,
      status: WORST.find((status) => views.some((v) => v.status === status))!,
      unsaved: views.some((v) => v.unsaved),
    };
  }

  private changed(): void {
    this.draw();
    this.letGo();
    askBeforeClosing(this, () => this.texts().some((text) => text.onlyInTab));
    this.listeners.forEach((listener) => listener());
  }
}

/** The editor for a ticket: the one still holding unsaved text from before, so that no text ever has two savers. */
export function openTicketEditor(options: EditorOptions): TicketEditor {
  const key = editorKey(options);
  const editor = editors.get(key) ?? new TicketEditor(options);
  editors.set(key, editor);
  return editor;
}

/** Never replaces text: a template goes below what is there. */
export function addTemplate(text: string, type: TicketType): string {
  if (!text.trim()) return TEMPLATES[type];
  return text + (text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n") + TEMPLATES[type];
}
