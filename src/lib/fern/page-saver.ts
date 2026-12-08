import type { PageBlock } from "./page-doc";

export type SaveStatus = "saved" | "saving" | "retrying" | "conflict" | "invalid" | "missing";
export type Patch = { title?: string; doc?: PageBlock[] };
export type SaveCall = Patch & { baseRevision: number; saveId: string };
export type SaveReply =
  | { ok: true; revision: number }
  | { ok: false; conflict: true; latest: { title: string; doc: PageBlock[]; revision: number } }
  | { ok: false; rejected: "invalid" | "missing" };

type Options = {
  revision: number;
  save: (call: SaveCall) => Promise<SaveReply>;
  onStatus: (status: SaveStatus) => void;
  onConflict: (latest: { title: string; doc: PageBlock[]; revision: number }) => void;
  /** Called after each confirmed save, with whether more edits are still waiting. */
  onSaved?: (state: { revision: number; moreWaiting: boolean }) => void;
  newId?: () => string;
  delay?: number;
  retryDelays?: number[];
};

/**
 * Keeps one page's saves in order. Edits wait about 800 ms for more typing, one save runs at a time,
 * and a save that failed is retried with the same id, so a save that actually landed is not applied twice.
 */
export class PageSaver {
  private revision: number;
  private pending: Patch = {};
  private inflight: { patch: Patch; saveId: string } | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private stopped = false;
  private conflicted = false;
  /** Content the server refused. It stays unsaved, and joins the next edit, so nothing is lost or reported as saved. */
  private held: Patch | null = null;
  private heldReason: "invalid" | "missing" = "invalid";
  private readonly o: Required<Omit<Options, "onSaved" | "revision">> & Pick<Options, "onSaved">;

  constructor(options: Options) {
    this.revision = options.revision;
    this.o = { newId: () => crypto.randomUUID(), delay: 800, retryDelays: [2000, 5000, 15_000, 30_000], ...options };
  }

  /**
   * Unsaved text that no retry will ever send: a conflict, or a save the server refused (too big, page gone).
   * Only the person can resolve it, from the page itself.
   */
  get waitsForPerson() { return this.conflicted || this.held !== null; }

  get hasUnsaved() { return this.conflicted || this.held !== null || this.inflight !== null || this.pending.title !== undefined || this.pending.doc !== undefined; }

  edit(patch: Patch): void {
    if (this.stopped || this.conflicted) return;
    // A new edit retries anything the server refused, with the newest text laid over it.
    if (this.held && patch.doc === undefined) {
      // A rename alone must not drag the refused body back out: send the title, keep the body held.
      const { doc, ...rest } = this.held;
      this.pending = { ...rest, ...this.pending, ...patch };
      this.held = doc === undefined ? null : { doc };
    } else {
      this.pending = { ...(this.held ?? {}), ...this.pending, ...patch };
      this.held = null;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.o.delay);
  }

  /** Saves what is waiting now, for blur, tab hide and leaving the page. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) return this.running;
    this.running = this.drain().finally(() => { this.running = null; });
    return this.running;
  }

  /** Stops timers. Anything already sent still completes on the server. */
  dispose(): void { this.stopped = true; clearTimeout(this.timer); }

  private async drain(): Promise<void> {
    while (!this.stopped && !this.conflicted && (this.inflight || this.pending.title !== undefined || this.pending.doc !== undefined)) {
      if (!this.inflight) { this.inflight = { patch: this.pending, saveId: this.o.newId() }; this.pending = {}; }
      this.o.onStatus("saving");
      let reply: SaveReply;
      try {
        reply = await this.o.save({ ...this.inflight.patch, baseRevision: this.revision, saveId: this.inflight.saveId });
      } catch {
        this.o.onStatus("retrying");
        const wait = this.o.retryDelays[Math.min(this.failures++, this.o.retryDelays.length - 1)];
        clearTimeout(this.timer);
        if (!this.stopped) this.timer = setTimeout(() => void this.flush(), wait);
        return;
      }
      this.failures = 0;
      if (!reply.ok && "rejected" in reply) {
        // Refused for good (a bad document) or the page is gone. Keep the text, do not retry it as it is,
        // and try again with the next edit. Status stays honest: it is not saved.
        const newer = this.pending.title !== undefined || this.pending.doc !== undefined;
        const { doc: sentDoc, ...sentRest } = this.inflight.patch;
        this.inflight = null;
        this.heldReason = reply.rejected;
        if (newer) {
          // Edits made while this request was out go straight back out. A refused body stays held unless a newer body replaces it.
          if (this.pending.doc === undefined && sentDoc !== undefined) {
            this.held = { ...(this.held ?? {}), doc: sentDoc };
            this.pending = { ...sentRest, ...this.pending };
          } else {
            this.pending = { ...(this.held ?? {}), ...sentRest, ...(sentDoc === undefined ? {} : { doc: sentDoc }), ...this.pending };
            this.held = null;
          }
          continue;
        }
        this.held = { ...(this.held ?? {}), ...sentRest, ...(sentDoc === undefined ? {} : { doc: sentDoc }) };
        this.pending = {};
        this.o.onStatus(reply.rejected);
        return;
      }
      if (!reply.ok) {
        this.conflicted = true;
        this.inflight = null;
        this.o.onStatus("conflict");
        this.o.onConflict(reply.latest);
        return;
      }
      this.revision = reply.revision;
      this.inflight = null;
      const moreWaiting = this.held !== null || this.pending.title !== undefined || this.pending.doc !== undefined;
      this.o.onSaved?.({ revision: this.revision, moreWaiting });
    }
    if (!this.stopped && !this.conflicted) this.o.onStatus(this.held ? this.heldReason : "saved");
  }
}
