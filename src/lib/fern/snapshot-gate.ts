/**
 * One gate for every page refresh. A server snapshot may replace the task/event state only when no write
 * is pending and no write has started since the refresh that produced it was requested; otherwise it is
 * discarded and one refresh is queued for when the store is idle. A failed write queues a refresh too.
 */
export function createSnapshotGate(refresh: () => void) {
  let pending = 0;
  let epoch = 0; // counts writes started
  let refreshEpoch = 0; // epoch when refresh() was last called
  let queued = false;
  let held = false;
  const discarded = new WeakSet<object>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  const idle = () => pending === 0 && !held;
  const run = () => {
    queued = false;
    refreshEpoch = epoch;
    refresh();
  };
  const flush = () => {
    if (queued && idle()) run();
  };

  return {
    beginWrite() {
      pending++;
      epoch++;
      notify();
    },
    endWrite(ok: boolean) {
      pending = Math.max(0, pending - 1);
      if (!ok) queued = true;
      flush();
      notify();
    },
    hold(on: boolean) {
      if (held === on) return;
      held = on;
      if (!on) flush();
      notify();
    },
    requestRefresh() {
      queued = true;
      flush();
    },
    /**
     * `payload` identifies one server snapshot. A payload that was discarded stays discarded however often it is
     * offered again, so the halves of one snapshot always get the same answer.
     */
    offerSnapshot(payload: object): "apply" | "discard" {
      if (discarded.has(payload)) return "discard";
      if (pending === 0 && !held && epoch === refreshEpoch) return "apply";
      discarded.add(payload);
      queued = true;
      flush();
      return "discard";
    },
    busy: () => pending > 0 || held,
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

export type SnapshotGate = ReturnType<typeof createSnapshotGate>;
