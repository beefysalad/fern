import type { OpenPage } from "./open-pages";

export type TextStatus = "saved" | "saving" | "retrying" | "conflict" | "invalid" | "missing";

export type TextSaveReply<B> =
  | { ok: true; base: B }
  | { ok: false; latest: { text: string; base: B } }
  | { ok: false; rejected: "invalid" | "missing"; message?: string };

/** Unsaved text, and what it was typed over. `sent` is the part of it that may have reached the server without an answer. */
export type Unsaved<B> = { text: string; base: B; stored: string; sent: string | null };

type Options<B> = {
  /** What the server compares to notice a change made elsewhere: a revision, or the stored text itself. */
  base: B;
  /** The text stored under `base`. */
  text: string;
  /** Text typed over `base` in an earlier editor, to go on with. */
  unsaved?: Pick<Unsaved<B>, "text" | "sent">;
  save: (text: string, base: B) => Promise<TextSaveReply<B>>;
  /** Combines a change made elsewhere with the text being typed, or gives null when only the person can. */
  merge?: (base: string, latest: string, mine: string) => string | null;
  /** "saved" is only ever reported when nothing is left to save, so it is the moment to drop the browser's copy. */
  onStatus: (status: TextStatus) => void;
  /** The text to show in place of what was typed: a merge, or the newer text the person chose. */
  onText?: (text: string) => void;
  delay?: number;
  retryDelays?: number[];
};

/**
 * Keeps the saves of one text in order, like `PageSaver` does for a page: edits wait for a pause in typing, one save runs
 * at a time, and a save that failed is sent again. Text the server has not confirmed is never dropped.
 */
export class TextSaver<B> {
  private over: B;
  /** The text the server is known to hold, which a merge compares with. */
  private stored: string;
  private pending: string | null = null;
  private inflight: string | null = null;
  /** The last text sent, when the server refused it. It counts as unsaved until the next edit replaces it. */
  private refused: { text: string; reason: "invalid" | "missing" } | null = null;
  /** Text an earlier editor sent without hearing back, so that finding it on the server is no surprise. */
  private earlier: string | null = null;
  private conflict: { text: string; base: B } | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private stopped = false;
  private readonly o: Options<B> & { delay: number; retryDelays: number[] };

  constructor(options: Options<B>) {
    this.over = options.base;
    this.stored = options.text;
    this.o = { ...options, delay: options.delay ?? 800, retryDelays: options.retryDelays ?? [2000, 5000, 15_000, 30_000] };
    if (options.unsaved) {
      this.earlier = options.unsaved.sent;
      this.edit(options.unsaved.text);
    }
  }

  /** What the next save is based on. */
  get base(): B { return this.over; }

  get unsaved(): Unsaved<B> | null {
    const text = this.pending ?? this.inflight ?? this.refused?.text;
    return this.stopped || text === undefined ? null : { text, base: this.over, stored: this.stored, sent: this.inflight ?? this.earlier };
  }

  get hasUnsaved(): boolean { return this.unsaved !== null; }

  /** Unsaved text that no retry will send: a conflict, or text the server refused. */
  get needsPerson(): boolean { return !this.stopped && (this.conflict !== null || this.refused !== null); }

  /** The newer text of an open conflict. */
  get latest(): string | null { return this.stopped ? null : this.conflict?.text ?? null; }

  edit(text: string): void {
    if (this.stopped) return;
    this.refused = null;
    this.pending = text;
    if (!this.conflict) this.schedule(this.o.delay);
  }

  /** Saves what is waiting now, for blur, tab hide and leaving the page. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.drain().finally(() => {
      this.running = null;
      // Something a callback asked for while this was finishing.
      if (this.pending !== null && this.inflight === null && !this.conflict) this.schedule(0);
    });
    return this.running;
  }

  /** Settles a conflict: "mine" saves over the newer text, "latest" drops what was typed. */
  resolve(choice: "mine" | "latest"): void {
    if (!this.conflict || this.stopped) return;
    const { text, base } = this.conflict;
    this.conflict = null;
    this.over = base;
    this.stored = text;
    if (choice === "mine") {
      void this.flush();
      return;
    }
    this.pending = null;
    this.o.onText?.(text);
    this.o.onStatus("saved");
  }

  /** Gives the unsaved text up to another editor, and stops. */
  handOver(): Unsaved<B> | null {
    const unsaved = this.unsaved;
    this.dispose();
    return unsaved;
  }

  /** Stops, and drops unsaved text. A save already sent still completes on the server. */
  dispose(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.flush(), ms);
  }

  private async drain(): Promise<void> {
    while (!this.stopped && !this.conflict && (this.inflight !== null || this.pending !== null)) {
      if (this.inflight === null) {
        this.inflight = this.pending!;
        this.pending = null;
      }
      const sent = this.inflight;
      this.o.onStatus("saving");
      let reply: TextSaveReply<B>;
      try {
        reply = await this.o.save(sent, this.over);
      } catch {
        if (this.stopped) return;
        this.o.onStatus("retrying");
        this.schedule(this.o.retryDelays[Math.min(this.failures++, this.o.retryDelays.length - 1)]);
        return;
      }
      this.failures = 0;
      this.inflight = null;
      if (reply.ok) {
        this.over = reply.base;
        this.stored = sent;
        this.earlier = null;
      } else if ("rejected" in reply) {
        // A correction typed meanwhile goes straight out instead.
        if (this.pending === null) this.refused = { text: sent, reason: reply.rejected };
      } else {
        this.settle(reply.latest, this.pending ?? sent);
      }
    }
    if (this.stopped || this.conflict) return;
    this.o.onStatus(this.refused?.reason ?? "saved");
  }

  /** The text changed elsewhere: saves the merged text next, or stops for the person to choose. */
  private settle(latest: { text: string; base: B }, mine: string): void {
    // The server trims short texts, so an earlier save may come back without its spaces.
    const ours = latest.text === mine || (this.earlier !== null && (latest.text === this.earlier || latest.text === this.earlier.trim()));
    this.earlier = null;
    const merged = ours ? mine : this.o.merge?.(this.stored, latest.text, mine) ?? null;
    this.pending = merged ?? mine;
    if (merged === null) {
      this.conflict = latest;
      if (!this.stopped) this.o.onStatus("conflict");
      return;
    }
    this.over = latest.base;
    this.stored = latest.text;
    if (merged !== mine && !this.stopped) this.o.onText?.(merged);
  }
}

/** What sign-out needs from one text being edited. Track each text of a ticket by itself, under "ticket:" and the ticket's id. `isStored` is whether the browser holds a copy of it. */
export const openText = <B>(title: () => string, saver: TextSaver<B>, isStored = () => true): OpenPage => ({
  title,
  hasUnsaved: () => saver.hasUnsaved,
  flush: () => saver.flush(),
  needsPerson: () => saver.needsPerson,
  unstored: () => (isStored() ? "" : saver.unsaved?.text ?? ""),
});
