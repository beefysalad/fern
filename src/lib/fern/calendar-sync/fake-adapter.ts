import { SyncEventError, SyncTokenExpiredError, type CalendarAdapter, type ExternalEvent, type ListResult, type PushEvent, type PushResult } from "./types";

/**
 * An in-memory calendar for tests. It behaves like a provider: every change bumps a version,
 * `list` with a sync token returns only what changed since, and an edit made through `create`
 * or `update` stamps a fresh etag and update time.
 */
export class FakeCalendar implements CalendarAdapter {
  version = 0;
  private serial = 0;
  private items = new Map<string, { event: ExternalEvent; v: number }>();
  private gone: { id: string; v: number }[] = [];
  calls = { list: 0, create: 0, update: 0, remove: 0 };
  /** The next call of any kind throws this, once. */
  failNext: Error | null = null;
  /** Milliseconds a `create` takes to answer after the provider has stored the event (a slow network). */
  createDelayMs = 0;
  /** `update` throws `SyncEventError` for these ids, every time. */
  rejectUpdates = new Set<string>();
  /** `create` throws `SyncEventError` while true. */
  rejectCreates = false;
  lastUpdate: { externalId: string; opts?: { fernOriginated?: boolean } } | null = null;
  /** When set, `list` with a sync token throws `SyncTokenExpiredError`, once. */
  expireToken = false;

  constructor(private now: () => Date = () => new Date()) {}

  private check() {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
  }
  private stamp(): { etag: string; updatedAt: string } {
    this.version += 1;
    return { etag: `"v${this.version}"`, updatedAt: this.now().toISOString() };
  }

  /** Test helper: something changed in the provider's own app. */
  put(partial: Partial<ExternalEvent> & { externalId: string }, updatedAt?: string): ExternalEvent {
    const old = this.items.get(partial.externalId)?.event;
    const s = this.stamp();
    const event: ExternalEvent = {
      title: "Event",
      startsAt: "2026-12-07T09:00:00.000Z",
      endsAt: "2026-12-07T10:00:00.000Z",
      url: null,
      repeat: "NONE",
      repeatUntil: null,
      readOnly: false,
      timeZone: null,
      ...old,
      ...partial,
      etag: s.etag,
      updatedAt: updatedAt ?? s.updatedAt,
    };
    this.items.set(event.externalId, { event, v: this.version });
    return event;
  }
  /** Test helper: the provider's copy of an event. */
  get(externalId: string): ExternalEvent | undefined {
    return this.items.get(externalId)?.event;
  }
  /** Test helper: an event was deleted in the provider's own app. */
  drop(externalId: string) {
    this.items.delete(externalId);
    this.version += 1;
    this.gone.push({ id: externalId, v: this.version });
  }
  get size() {
    return this.items.size;
  }

  async list({ syncToken }: { syncToken: string | null }): Promise<ListResult> {
    this.calls.list += 1;
    this.check();
    if (syncToken && this.expireToken) {
      this.expireToken = false;
      throw new SyncTokenExpiredError("sync token expired");
    }
    const since = syncToken ? Number(syncToken.slice(1)) : -1;
    return {
      upserts: [...this.items.values()].filter((i) => i.v > since).map((i) => i.event),
      deletedIds: syncToken ? this.gone.filter((g) => g.v > since).map((g) => g.id) : [],
      nextSyncToken: `v${this.version}`,
    };
  }
  async create(event: PushEvent, wanted?: string): Promise<PushResult> {
    this.calls.create += 1;
    this.check();
    if (this.rejectCreates) throw new SyncEventError("rejected");
    const externalId = wanted ?? `fake-${(this.serial += 1)}`;
    const e = this.put({ ...event, externalId }); // a repeated create with the same id just rewrites it, as Google's 409 fallback does
    if (this.createDelayMs) await new Promise((r) => setTimeout(r, this.createDelayMs));
    return { externalId, etag: e.etag, updatedAt: e.updatedAt };
  }
  async update(externalId: string, event: PushEvent, opts?: { fernOriginated?: boolean }) {
    this.calls.update += 1;
    this.check();
    this.lastUpdate = { externalId, opts };
    if (this.rejectUpdates.has(externalId)) throw new SyncEventError("rejected");
    if (!this.items.has(externalId)) throw new Error("not found");
    const e = this.put({ ...event, externalId });
    return { etag: e.etag, updatedAt: e.updatedAt };
  }
  async remove(externalId: string): Promise<void> {
    this.calls.remove += 1;
    this.check();
    this.drop(externalId);
  }
}
