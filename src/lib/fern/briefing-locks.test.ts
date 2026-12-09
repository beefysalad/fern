import { describe, expect, it } from "vitest";
import { isLocked, lockAdding, lockUnsaved, unlock, type ItemLocks } from "./briefing-locks";

describe("item locks", () => {
  it("locks an item from the click until a real signal, and only that item", () => {
    const locks: ItemLocks = lockAdding({}, "b1:i1");
    expect(isLocked(locks, "b1:i1")).toBe("adding");
    expect(isLocked(locks, "b1:i2")).toBeNull();
    expect(isLocked(locks, "b2:i1")).toBeNull();
  });

  it("keeps an unsaved item locked: it cannot go back to adding, and only a real failure of the create unlocks an add", () => {
    const locks = lockUnsaved(lockAdding({}, "b1:i1"), "b1:i1");
    expect(isLocked(locks, "b1:i1")).toBe("unsaved");
    // A second click while unsaved (or adding) never starts another add.
    expect(lockAdding(locks, "b1:i1")).toBe(locks);
    // The create failing is a signal for an item that is adding, never for one that is unsaved.
    expect(unlock(locks, "b1:i1", "adding")).toBe(locks);
    expect(isLocked(unlock(lockAdding({}, "x"), "x", "adding"), "x")).toBeNull();
  });

  it("settles an add into nothing once the briefing records it", () => {
    expect(isLocked(unlock(lockAdding({}, "k"), "k", "adding"), "k")).toBeNull();
  });
});
