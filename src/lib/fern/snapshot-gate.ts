/**
 * One gate for every page refresh. A server snapshot may replace the task/event state only when no write
 * is pending and no write has started since the refresh that produced it was requested; otherwise it is
 * discarded and one refresh is queued for when the store is idle. A failed write queues a refresh too.
 * A refresh stays "awaiting" until a payload is offered (Next can drop a refresh when a navigation starts), so it is
 * retried on a route change and, with a bounded backoff, after a timeout.
 */
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000];

export function createSnapshotGate(refresh: () => void) {
  let pending = 0;
  let epoch = 0; // counts writes started
  // Epochs at which each outstanding refresh was requested, oldest first. Payloads arrive in request order, so each
  // one is judged against its own request, not the latest. `consumed` means the last entry already judged a payload.
  let requests: number[] = [];
  let consumed = false;
  let queued = false;
  let held = false;
  let applied = false; // a first snapshot has been applied; before that a dialog cannot hold one back
  let awaiting = false; // a refresh was sent and no payload has been offered since
  let retries = 0;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const discarded = new WeakSet<object>();

  const idle = () => pending === 0 && !held;
  const arm = () => {
    clearTimeout(timer);
    timer = undefined;
    if (retries >= RETRY_DELAYS_MS.length) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (disposed || !awaiting) return;
      retries++;
      if (idle()) run();
      else queued = true;
    }, RETRY_DELAYS_MS[retries]);
  };
  const run = () => {
    if (disposed) return;
    queued = false;
    if (consumed) requests = [];
    consumed = false;
    requests.push(epoch);
    awaiting = true;
    arm();
    refresh();
  };
  const flush = () => {
    if (queued && idle()) run();
  };

  return {
    /** The owner unmounted: drop the pending retry timer and make every later refresh a no-op. */
    /** Re-enable after a dispose (React strict mode remounts effects on the same gate). */
    activate() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      timer = undefined;
    },
    beginWrite() {
      pending++;
      epoch++;
    },
    endWrite(ok: boolean) {
      pending = Math.max(0, pending - 1);
      if (!ok) queued = true;
      flush();
    },
    hold(on: boolean) {
      if (held === on) return;
      held = on;
      if (!on) flush();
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
      // A payload already judged and discarded is a pure no-op: it must not clear the watchdog or retry state.
      if (discarded.has(payload)) return "discard";
      awaiting = false;
      retries = 0;
      clearTimeout(timer);
      timer = undefined;
      let own: number;
      if (requests.length > 1) own = requests.shift()!;
      else {
        own = requests[0] ?? 0;
        consumed = true;
      }
      if (pending === 0 && (!held || !applied) && epoch === own) {
        applied = true;
        return "apply";
      }
      discarded.add(payload);
      queued = true;
      flush();
      return "discard";
    },
    /** The page changed route: if the last refresh never produced a payload (Next dropped it), ask again. Not counted against the timeout retries. */
    retryIfAwaiting() {
      if (awaiting && idle()) run();
    },
  };
}

export type SnapshotGate = ReturnType<typeof createSnapshotGate>;
