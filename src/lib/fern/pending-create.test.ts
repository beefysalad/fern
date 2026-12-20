import { describe, expect, it, vi } from "vitest";
import { startCreate } from "./pending-create";

const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(onSaved: (s: { id: string }) => void | Promise<void> = () => {}) {
  let resolve!: (v: { id: string }) => void, reject!: (e: Error) => void;
  const saving = new Promise<{ id: string }>((a, b) => ((resolve = a), (reject = b)));
  const fns = { remove: vi.fn(async (id: string) => void id), onSaved: vi.fn(onSaved), onSaveFailed: vi.fn(), onRemoved: vi.fn(), onRemoveFailed: vi.fn(), begin: vi.fn(), end: vi.fn() };
  return { item: startCreate({ save: () => saving, ...fns }), resolve, reject, ...fns };
}

describe("startCreate", () => {
  it("saves once and reports it", async () => {
    const t = setup();
    expect(t.begin).toHaveBeenCalledTimes(1);
    t.resolve({ id: "a" });
    await settle();
    expect(t.onSaved).toHaveBeenCalledWith({ id: "a" });
    expect(t.remove).not.toHaveBeenCalled();
    expect(t.end.mock.calls).toEqual([[true]]);
  });

  it("removes the saved copy when it was taken back while saving, holding refreshes until then", async () => {
    const t = setup();
    t.item.cancel();
    expect(t.remove).not.toHaveBeenCalled();
    t.resolve({ id: "a" });
    await settle();
    expect(t.onSaved).not.toHaveBeenCalled();
    expect(t.remove.mock.calls).toEqual([["a"]]);
    expect(t.onRemoved).toHaveBeenCalledTimes(1);
    expect(t.begin).toHaveBeenCalledTimes(1);
    expect(t.end.mock.calls).toEqual([[true]]);
  });

  it("removes it by its saved id afterwards, once, however often it is asked", async () => {
    const t = setup();
    t.resolve({ id: "a" });
    await settle();
    t.item.cancel();
    t.item.cancel();
    await settle();
    expect(t.remove.mock.calls).toEqual([["a"]]);
    expect(t.begin).toHaveBeenCalledTimes(2);
    expect(t.end.mock.calls).toEqual([[true], [true]]);
  });

  it("can be taken back from the very moment it is saved", async () => {
    const t = setup(() => t.item.cancel());
    t.resolve({ id: "a" });
    await settle();
    expect(t.remove.mock.calls).toEqual([["a"]]);
  });

  it("reports a failed save, but not for an item nobody wants any more", async () => {
    const wanted = setup();
    wanted.reject(new Error("offline"));
    await settle();
    expect(wanted.onSaveFailed).toHaveBeenCalledTimes(1);
    expect(wanted.end.mock.calls).toEqual([[false]]);

    const undone = setup();
    undone.item.cancel();
    undone.reject(new Error("offline"));
    await settle();
    expect(undone.onSaveFailed).not.toHaveBeenCalled();
    expect(undone.remove).not.toHaveBeenCalled();
  });

  it("never leaves the write open, even when a callback throws", async () => {
    const t = setup();
    t.onSaveFailed.mockImplementation(() => {
      throw new Error("bug");
    });
    t.reject(new Error("offline"));
    await settle();
    expect(t.end.mock.calls).toEqual([[false]]);
  });

  it("reports a failed removal and asks for a refresh, before and after the save", async () => {
    for (const early of [true, false]) {
      const t = setup();
      t.remove.mockRejectedValue(new Error("offline"));
      if (early) t.item.cancel();
      t.resolve({ id: "a" });
      await settle();
      if (!early) t.item.cancel();
      await settle();
      expect(t.onRemoveFailed.mock.calls).toEqual([["a"]]);
      expect(t.onRemoved).not.toHaveBeenCalled();
      expect(t.end).toHaveBeenLastCalledWith(false);
    }
  });
});
