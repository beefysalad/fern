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
  private readonly o: Required<Omit<Options, "onSaved" | "revision">> & Pick<Options, "onSaved">;

  constructor(options: Options) {
    this.revision = options.revision;
    this.o = { newId: () => crypto.randomUUID(), delay: 800, retryDelays: [2000, 5000, 15_000, 30_000], ...options };
  }

  get hasUnsaved() { return !this.conflicted && (this.inflight !== null || this.pending.title !== undefined || this.pending.doc !== undefined); }

  edit(patch: Patch): void {
    if (this.stopped || this.conflicted) return;
    this.pending = { ...this.pending, ...patch };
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
        this.inflight = null;
        if (reply.rejected === "missing") {
          this.conflicted = true; // Nothing more can be saved to a page that is gone.
          this.o.onStatus("missing");
          return;
        }
        // The server refused this content for good. Drop it so a corrected edit can still go through.
        const more = this.pending.title !== undefined || this.pending.doc !== undefined;
        if (!more) { this.o.onStatus("invalid"); return; }
        continue;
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
      const moreWaiting = this.pending.title !== undefined || this.pending.doc !== undefined;
      this.o.onSaved?.({ revision: this.revision, moreWaiting });
    }
    if (!this.stopped && !this.conflicted) this.o.onStatus("saved");
  }
}
