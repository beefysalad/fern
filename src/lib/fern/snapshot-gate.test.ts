import { describe, expect, it, vi } from "vitest";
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
    expect(g.busy()).toBe(true);
    g.requestRefresh();
    g.requestRefresh();
    expect(refresh).not.toHaveBeenCalled();
    g.hold(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(g.busy()).toBe(false);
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

  it("busy is true while a write is pending and subscribers hear changes", () => {
    const { g } = make();
    const cb = vi.fn();
    g.subscribe(cb);
    g.beginWrite();
    expect(g.busy()).toBe(true);
    g.endWrite(true);
    expect(g.busy()).toBe(false);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
