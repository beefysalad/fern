import { afterEach, describe, expect, it, vi } from "vitest";
import { createSnapshotGate } from "./snapshot-gate";

const make = () => {
  const refresh = vi.fn();
  return { refresh, g: createSnapshotGate(refresh) };
};

describe("createSnapshotGate", () => {
  it("applies the first snapshot when nothing was requested and no write ran", () => {
    const { g, refresh } = make();
    expect(g.offerSnapshot({})).toBe("apply");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("discards an older snapshot when a create settled after the refresh was requested, however often that payload is offered", () => {
    const { g, refresh } = make();
    g.requestRefresh();
    expect(refresh).toHaveBeenCalledTimes(1);
    g.beginWrite();
    g.endWrite(true);
    const stale = {};
    expect(g.offerSnapshot(stale)).toBe("discard");
    expect(refresh).toHaveBeenCalledTimes(2);
    // The same payload is offered again (the events half of one layout render): still stale.
    expect(g.offerSnapshot(stale)).toBe("discard");
    expect(refresh).toHaveBeenCalledTimes(2);
    // The payload the queued refresh brings is new, so it is applied.
    expect(g.offerSnapshot({})).toBe("apply");
  });

  it("discards a snapshot that arrives under an open dialog and applies the one after it closes", () => {
    const { g, refresh } = make();
    g.offerSnapshot({});
    g.requestRefresh();
    g.hold(true);
    const inFlight = {};
    expect(g.offerSnapshot(inFlight)).toBe("discard");
    expect(g.offerSnapshot(inFlight)).toBe("discard");
    expect(refresh).toHaveBeenCalledTimes(1);
    g.hold(false);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(g.offerSnapshot({})).toBe("apply");
  });

  it("discards a snapshot that arrives while a delete is pending, then refreshes once it settles", () => {
    const { g, refresh } = make();
    g.requestRefresh();
    g.beginWrite();
    expect(g.offerSnapshot({})).toBe("discard");
    expect(refresh).toHaveBeenCalledTimes(1);
    g.endWrite(true);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(g.offerSnapshot({})).toBe("apply");
  });

  it("applies the snapshot when the write began and ended before the refresh was requested", () => {
    const { g, refresh } = make();
    g.beginWrite();
    g.endWrite(true);
    g.requestRefresh();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(g.offerSnapshot({})).toBe("apply");
  });

  it("waits for the write to settle and sends one refresh for two requests", () => {
    const { g, refresh } = make();
    g.beginWrite();
    g.requestRefresh();
    g.requestRefresh();
    expect(refresh).not.toHaveBeenCalled();
    g.endWrite(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(g.offerSnapshot({})).toBe("apply");
  });

  it("waits for every pending write", () => {
    const { g, refresh } = make();
    g.beginWrite();
    g.beginWrite();
    g.requestRefresh();
    g.endWrite(true);
    expect(refresh).not.toHaveBeenCalled();
    g.endWrite(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a failed write queues one refresh", () => {
    const { g, refresh } = make();
    g.beginWrite();
    g.endWrite(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a failed write waits while another is pending", () => {
    const { g, refresh } = make();
    g.beginWrite();
    g.beginWrite();
    g.endWrite(false);
    expect(refresh).not.toHaveBeenCalled();
    g.endWrite(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("holds requests while a dialog is open and sends one when it closes", () => {
    const { g, refresh } = make();
    g.hold(true);
    g.requestRefresh();
    g.requestRefresh();
    expect(refresh).not.toHaveBeenCalled();
    g.hold(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a held write failure refreshes only after the hold ends", () => {
    const { g, refresh } = make();
    g.hold(true);
    g.beginWrite();
    g.endWrite(false);
    expect(refresh).not.toHaveBeenCalled();
    g.hold(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("applies the first snapshot even when a dialog is already open, then holds later ones", () => {
    const { g, refresh } = make();
    g.hold(true);
    expect(g.offerSnapshot({})).toBe("apply");
    expect(refresh).not.toHaveBeenCalled();
    g.requestRefresh();
    expect(g.offerSnapshot({})).toBe("discard");
  });

  describe("a refresh that Next dropped", () => {
    const timed = () => {
      vi.useFakeTimers();
      return make();
    };
    afterEach(() => vi.useRealTimers());

    it("retries on a route change while no payload has arrived", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.retryIfAwaiting();
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it("fires no refresh after dispose, from the timer or a route change or a request", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.dispose();
      vi.advanceTimersByTime(120_000);
      g.retryIfAwaiting();
      g.requestRefresh();
      g.endWrite(false);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("does not retry once a payload was offered", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.offerSnapshot({});
      g.retryIfAwaiting();
      vi.advanceTimersByTime(120_000);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("does not retry on a route change while a write is pending", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.beginWrite();
      g.retryIfAwaiting();
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("retries after a timeout with backoff and stops after a bounded number of tries", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      vi.advanceTimersByTime(5_000);
      expect(refresh).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(10_000);
      expect(refresh).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(20_000);
      expect(refresh).toHaveBeenCalledTimes(4);
      vi.advanceTimersByTime(10 * 60_000);
      expect(refresh).toHaveBeenCalledTimes(4);
    });

    it("a payload arriving cancels the pending retry", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.offerSnapshot({});
      vi.advanceTimersByTime(60_000);
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it("a timeout that fires during a write waits for it instead of refreshing", () => {
      const { g, refresh } = timed();
      g.requestRefresh();
      g.beginWrite();
      vi.advanceTimersByTime(5_000);
      expect(refresh).toHaveBeenCalledTimes(1);
      g.endWrite(true);
      expect(refresh).toHaveBeenCalledTimes(2);
    });
  });
  describe("payloads are judged against their own request", () => {
    it("a write between two refreshes makes the older payload stale and the newer one fresh", () => {
      const refresh = vi.fn();
      const g = createSnapshotGate(refresh);
      g.requestRefresh(); // refresh A, before the write
      g.beginWrite();
      g.endWrite(true); // the write settles; this queues nothing yet
      g.requestRefresh(); // refresh B, after the write
      const a = {};
      const b = {};
      expect(g.offerSnapshot(a)).toBe("discard");
      expect(g.offerSnapshot(b)).toBe("apply");
    });
  });
  it("a discarded payload offered again does not reset the retry state", () => {
    vi.useFakeTimers();
    try {
      const refresh = vi.fn();
      const g = createSnapshotGate(refresh);
      g.requestRefresh();
      g.beginWrite();
      const p = {};
      expect(g.offerSnapshot(p)).toBe("discard");
      g.endWrite(true);
      expect(refresh).toHaveBeenCalledTimes(2); // the queued refresh after the discard; now awaiting again
      expect(g.offerSnapshot(p)).toBe("discard"); // duplicate: a no-op
      vi.advanceTimersByTime(5_000); // the watchdog must still be armed
      expect(refresh).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });
});
