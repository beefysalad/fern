import type { OpenVault } from "./crypto";
import type { VaultRecord } from "./types";

export type Unlocked = OpenVault & { userId: string; vault: VaultRecord };

/** Memory only. The page owns timers, event listeners and clearing its rendered plaintext. */
export function createUnlockSession(opts: { idleMs: number; now: () => number; onLock: () => void }) {
  let value: Unlocked | null = null;
  let deadline = 0;
  let generation = 0;

  const lock = () => {
    const wasOpen = value !== null;
    value = null;
    deadline = 0;
    // Even a locked setup/recovery screen can have asynchronous work to invalidate.
    generation++;
    if (wasOpen) opts.onLock();
  };
  const current = () => {
    if (value && opts.now() >= deadline) lock();
    return value;
  };
  return {
    unlock(u: Unlocked): void {
      generation++;
      value = u;
      deadline = opts.now() + opts.idleMs;
    },
    current,
    touch(): void { if (current()) deadline = opts.now() + opts.idleMs; },
    lock,
    generation: () => { current(); return generation; },
  };
}

/** Notify other open pages on sign-out or an explicit Lock, without retaining a channel. */
export function announceLock(): void {
  if (typeof BroadcastChannel === "undefined") return;
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel("fern-passwords");
    channel.postMessage("lock");
  } catch {
    // A disabled browser facility must not prevent this tab from locking or signing out.
  } finally {
    channel?.close();
  }
}
