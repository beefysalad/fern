import { beforeEach, describe, expect, it, vi } from "vitest";
import { announceLock, createUnlockSession, type Unlocked } from "./session";

const unlocked = { userId: "owner" } as Unlocked;
let clock: number;
const onLock = vi.fn();
const make = () => createUnlockSession({ idleMs: 100, now: () => clock, onLock });
beforeEach(() => { clock = 1000; onLock.mockClear(); });

describe("unlock session", () => {
  it("locks once the clock passes the idle deadline, even if no timer fired", () => {
    const session = make();
    session.unlock(unlocked);
    clock += 100;
    expect(session.current()).toBeNull();
    expect(session.current()).toBeNull();
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("touch extends the deadline; lock bumps the generation and calls onLock once", () => {
    const session = make();
    session.unlock(unlocked);
    clock += 90;
    session.touch();
    clock += 90;
    expect(session.current()).toBe(unlocked);
    const before = session.generation();
    session.lock();
    expect(session.generation()).toBeGreaterThan(before);
    session.lock();
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("work started before a lock can tell it must be discarded, even while initially locked", async () => {
    const session = make();
    const before = session.generation();
    const pending = Promise.resolve(unlocked);
    session.lock();
    await pending;
    expect(session.generation()).not.toBe(before);
    expect(session.current()).toBeNull();
    session.unlock(unlocked);
    const opened = session.generation();
    session.lock();
    session.unlock(unlocked);
    expect(session.generation()).not.toBe(opened);
  });

  it("touch cannot revive an expired session", () => {
    const session = make();
    session.unlock(unlocked);
    clock += 101;
    session.touch();
    expect(session.current()).toBeNull();
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("generation checks expire idle work even when no timer or current check has run", () => {
    const session = make();
    session.unlock(unlocked);
    const before = session.generation();
    clock += 100;
    expect(session.generation()).toBeGreaterThan(before);
    expect(onLock).toHaveBeenCalledTimes(1);
    expect(session.current()).toBeNull();
  });

  it("broadcasts lock then closes the short-lived channel", () => {
    const postMessage = vi.fn(), close = vi.fn();
    const channel = vi.fn(function () { return { postMessage, close }; });
    vi.stubGlobal("BroadcastChannel", channel);
    try {
      announceLock();
      expect(channel).toHaveBeenCalledWith("fern-passwords");
      expect(postMessage).toHaveBeenCalledWith("lock");
      expect(close).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it("is safe when BroadcastChannel is missing or unavailable", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    try { expect(() => announceLock()).not.toThrow(); } finally { vi.unstubAllGlobals(); }
    vi.stubGlobal("BroadcastChannel", function () { throw new Error("disabled"); });
    try { expect(() => announceLock()).not.toThrow(); } finally { vi.unstubAllGlobals(); }
  });
});
