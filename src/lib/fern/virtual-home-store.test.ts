import { expect, it } from "vitest";
import type { DraftStore } from "./page-drafts";
import { clearHomes, homeStore, NEW_HOME, openHome, readHome, writeHome, type SavedHome } from "./virtual-home-store";

const store = (): DraftStore => {
  const kept = new Map<string, string>();
  return { get length() { return kept.size; }, key: (i) => [...kept.keys()][i] ?? null, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) };
};
const at = (settled: number, x = 100): SavedHome => ({ ...NEW_HOME, settled, rest: "tv", doing: { use: "tv", item: "v1", since: 5 }, place: { x, y: 126, facing: "up" } });

it("keeps one home for each person", () => {
  const s = store();
  openHome(s, "u1");
  writeHome(s, "u1", at(10));
  expect(readHome(s, "u1")).toEqual(at(10));
  expect(readHome(s, "u2")).toEqual(NEW_HOME);
  openHome(s, "u1");
  expect(readHome(s, "u1")).toEqual(at(10));
});
it("lets the tab where something happened last win", () => {
  const s = store();
  openHome(s, "u1");
  writeHome(s, "u1", at(20));
  writeHome(s, "u1", at(10, 200));
  expect(readHome(s, "u1").place!.x).toBe(100);
  writeHome(s, "u1", at(20, 300));
  expect(readHome(s, "u1").place!.x).toBe(300);
});
it("is gone after a sign-out, and a page still open does not bring it back", () => {
  const s = store();
  s.setItem("other", "kept");
  for (const u of ["u1", "u2"]) { openHome(s, u); writeHome(s, u, at(10)); }
  clearHomes(s);
  writeHome(s, "u1", at(30));
  expect([s.length, s.getItem("other")]).toEqual([1, "kept"]);
});
it("starts new when what is kept cannot be read, or the browser keeps nothing", () => {
  const s = store();
  for (const bad of ["{", "null", '{"settled":"x"}', JSON.stringify({ ...at(1), rest: "roof" })]) {
    s.setItem("fern:home:u1", bad);
    expect(readHome(s, "u1")).toEqual(NEW_HOME);
  }
  const no = () => { throw new Error("refused"); };
  const refuses = { length: 1, key: no, getItem: no, setItem: no, removeItem: no } as unknown as DraftStore;
  openHome(refuses, "u1");
  writeHome(refuses, "u1", at(1));
  clearHomes(refuses);
  expect(readHome(refuses, "u1")).toEqual(NEW_HOME);
});

it("still works, until the page closes, when the browser blocks storage", () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
  try {
    openHome(homeStore(), "u1");
    writeHome(homeStore(), "u1", at(10));
    expect(readHome(homeStore(), "u1")).toEqual(at(10));
    clearHomes(homeStore());
    expect(readHome(homeStore(), "u1")).toEqual(NEW_HOME);
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
