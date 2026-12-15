import { describe, expect, it } from "vitest";
import { createLedger } from "./optimistic-ledger";

type V = { done: boolean; n: number };
const toggle = (v: V): V => ({ ...v, done: !v.done });
const inc = (v: V): V => ({ ...v, n: v.n + 1 });
const c: V = { done: false, n: 0 };

describe("createLedger", () => {
  it("one write ok returns apply(confirmed)", () => {
    const l = createLedger<V>();
    const t = l.begin("k", c, toggle);
    expect(l.settle(t, true)).toEqual({ value: toggle(c) });
  });

  it("one write failing returns the confirmed value", () => {
    const l = createLedger<V>();
    const t = l.begin("k", c, toggle);
    expect(l.settle(t, false)).toEqual({ value: c });
  });

  it("A ok, B fails: nothing at A, A's change kept at B", () => {
    const l = createLedger<V>();
    const a = l.begin("k", c, inc);
    const b = l.begin("k", inc(c), toggle);
    expect(l.settle(a, true)).toBeUndefined();
    expect(l.settle(b, false)).toEqual({ value: inc(c) });
  });

  it("A fails, B ok: only B's change applies to the confirmed value", () => {
    const l = createLedger<V>();
    const a = l.begin("k", c, toggle);
    const b = l.begin("k", toggle(c), toggle);
    expect(l.settle(a, false)).toBeUndefined();
    expect(l.settle(b, true)).toEqual({ value: toggle(c) });
  });

  it("three toggles, middle fails: net two toggles", () => {
    const l = createLedger<V>();
    const t1 = l.begin("k", c, toggle);
    const t2 = l.begin("k", toggle(c), toggle);
    const t3 = l.begin("k", c, toggle);
    expect(l.settle(t1, true)).toBeUndefined();
    expect(l.settle(t2, false)).toBeUndefined();
    expect(l.settle(t3, true)).toEqual({ value: toggle(toggle(c)) });
  });

  it("folds in begin order even when settled out of order", () => {
    const l = createLedger<V>();
    const a = l.begin("k", c, (v) => ({ ...v, n: v.n + 1 }));
    const b = l.begin("k", c, (v) => ({ ...v, n: v.n * 10 }));
    expect(l.settle(b, true)).toBeUndefined();
    expect(l.settle(a, true)).toEqual({ value: { done: false, n: 10 } });
  });

  it("after everything settles a new begin records the new confirmed value", () => {
    const l = createLedger<V>();
    l.settle(l.begin("k", c, toggle), true);
    const next = { done: true, n: 5 };
    const t = l.begin("k", next, inc);
    expect(l.settle(t, false)).toEqual({ value: next });
  });

  it("a begin while a write is pending keeps the first confirmed value", () => {
    const l = createLedger<V>();
    const a = l.begin("k", c, toggle);
    const b = l.begin("k", { done: true, n: 99 }, toggle);
    l.settle(a, false);
    expect(l.settle(b, false)).toEqual({ value: c });
  });

  it("keys are independent and pendingTotal counts across keys", () => {
    const l = createLedger<V>();
    const a = l.begin("a", c, toggle);
    const b1 = l.begin("b", c, toggle);
    const b2 = l.begin("b", c, toggle);
    expect(l.pending("a")).toBe(1);
    expect(l.pending("b")).toBe(2);
    expect(l.pendingTotal()).toBe(3);
    expect(l.settle(a, true)).toEqual({ value: toggle(c) });
    expect(l.pendingTotal()).toBe(2);
    expect(l.settle(b1, true)).toBeUndefined();
    expect(l.settle(b2, true)).toEqual({ value: toggle(toggle(c)) });
    expect(l.pendingTotal()).toBe(0);
    expect(l.pending("b")).toBe(0);
  });

  it("settling an unknown or already settled token is a no-op", () => {
    const l = createLedger<V>();
    const t = l.begin("k", c, toggle);
    l.settle(t, true);
    expect(l.settle(t, true)).toBeUndefined();
    expect(l.settle(999, true)).toBeUndefined();
  });
});
