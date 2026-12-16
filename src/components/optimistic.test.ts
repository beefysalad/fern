import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import { runOptimistic } from "./optimistic";

type Item = { id: number; done: boolean };
const toggle = (v: Item): Item => ({ ...v, done: !v.done });
const key = ["items"] as const;

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(initial: Item[], queryFn: () => Promise<Item[]> = async () => initial) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const fetches = vi.fn(queryFn);
  client.setQueryData(key, initial);
  // A live observer, so invalidation really refetches through the queryFn.
  const observer = new QueryObserver(client, { queryKey: key, queryFn: fetches, staleTime: Infinity });
  observer.subscribe(() => {});
  const spy = vi.spyOn(client, "invalidateQueries");
  const ledger = createLedger<Item>();
  const run = (id: number, send: () => Promise<unknown>) =>
    runOptimistic<Item[], Item, unknown>({
      client, ledger, queryKey: key, itemKey: `u:${id}`,
      read: (d) => d.find((i) => i.id === id),
      write: (d, v) => d.map((i) => (i.id === id ? v : i)),
      apply: toggle, send,
    });
  const data = () => client.getQueryData<Item[]>(key)!;
  return { client, ledger, run, data, fetches, spy };
}

describe("runOptimistic", () => {
  it("A ok + B fails on one item shows the folded value and invalidates once, after both", async () => {
    const { run, data, spy } = setup(
      [{ id: 1, done: false }, { id: 2, done: false }],
      async () => [{ id: 1, done: true }, { id: 2, done: false }], // what the server holds
    );
    const a = deferred(); const b = deferred();
    const pa = run(1, () => a.promise);
    await tick();
    const pb = run(1, () => b.promise);
    await tick();
    expect(data()[0].done).toBe(false); // toggled twice
    a.resolve();
    await pa;
    expect(spy).not.toHaveBeenCalled();
    b.reject(new Error("boom"));
    await expect(pb).rejects.toThrow("boom");
    expect(data()[0]).toEqual({ id: 1, done: true }); // toggle(c): A kept, B dropped
    expect(data()[1]).toEqual({ id: 2, done: false });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not invalidate while another item has a pending write", async () => {
    const { run, data, spy } = setup([{ id: 1, done: false }, { id: 2, done: false }]);
    const a = deferred(); const b = deferred();
    const p1 = run(1, () => a.promise);
    await tick();
    const p2 = run(2, () => b.promise);
    await tick();
    a.resolve();
    await p1;
    expect(spy).not.toHaveBeenCalled();
    expect(data()[1]).toEqual({ id: 2, done: true }); // item 2's patch survives
    b.resolve();
    await p2;
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("keeps the folded value and the invalidated flag when the refetch rejects", async () => {
    const { client, run, data, fetches } = setup([{ id: 1, done: false }]);
    fetches.mockImplementation(async () => { throw new Error("offline"); });
    const a = deferred();
    const p = run(1, () => a.promise);
    await tick();
    a.resolve();
    await p;
    await tick();
    expect(fetches).toHaveBeenCalled();
    expect(data()).toEqual([{ id: 1, done: true }]);
    expect(client.getQueryState(key)!.isInvalidated).toBe(true);
  });

  it("rethrows the send error", async () => {
    const { run, data } = setup([{ id: 1, done: false }]);
    await expect(run(1, async () => { throw new Error("nope"); })).rejects.toThrow("nope");
    expect(data()).toEqual([{ id: 1, done: false }]);
  });

  it("an absent item just sends and invalidates", async () => {
    const { run, spy } = setup([{ id: 1, done: false }]);
    const send = vi.fn(async () => "r");
    await expect(run(7, send)).resolves.toBe("r");
    expect(send).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  describe("several query keys on one ledger", () => {
    it("scopes one item id per query key and invalidates every key that was written", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
      const dayA = ["habits", "a"] as const;
      const dayB = ["habits", "b"] as const;
      client.setQueryData(dayA, [{ id: 1, done: false }]);
      client.setQueryData(dayB, [{ id: 1, done: true }]);
      const spy = vi.spyOn(client, "invalidateQueries");
      const ledger = createLedger<Item>();
      const run = (queryKey: readonly unknown[], send: () => Promise<unknown>) =>
        runOptimistic<Item[], Item, unknown>({
          client, ledger, queryKey, itemKey: "u:1",
          read: (d) => d.find((i) => i.id === 1),
          write: (d, v) => d.map((i) => (i.id === 1 ? v : i)),
          apply: toggle, send,
        });
      const a = deferred();
      const b = deferred();
      const pa = run(dayA, () => a.promise);
      const pb = run(dayB, () => b.promise);
      await tick();
      a.resolve();
      await pa;
      // A settled while B is pending: nothing is reconciled yet, and A keeps its own value (not B's).
      expect(client.getQueryData<Item[]>(dayA)![0].done).toBe(true);
      expect(spy).not.toHaveBeenCalled();
      b.resolve();
      await pb;
      expect(client.getQueryData<Item[]>(dayB)![0].done).toBe(false);
      const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
      expect(keys).toContain(JSON.stringify(dayA));
      expect(keys).toContain(JSON.stringify(dayB));
    });
  });
  it("a throwing patch settles its ledger token and does not strand later writes", async () => {
    const { client, ledger } = setup([{ id: 1, done: false }]);
    let calls = 0;
    const run = () => runOptimistic<Item[], Item, unknown>({
      client, ledger, queryKey: key, itemKey: "u:1",
      read: (d) => d.find((i) => i.id === 1),
      write: (d, v) => d.map((i) => (i.id === 1 ? v : i)),
      apply: (v) => { if (calls++ === 0) throw new Error("boom"); return toggle(v); },
      send: async () => "ok",
    });
    await expect(run()).rejects.toThrow("boom");
    expect(ledger.pendingTotal()).toBe(0);
    await run();
    expect(ledger.pendingTotal()).toBe(0);
  });
});
