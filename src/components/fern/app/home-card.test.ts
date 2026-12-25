import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const s = vi.hoisted(() => ({ wide: true, on: true, off: false, loaded: 0, set: vi.fn(), toast: vi.fn(), idle: null as null | (() => void) }));
vi.mock("../hooks/wide", () => ({ useWide: () => s.wide }));
vi.mock("../hooks/home-on-today", () => ({ useHomeOnToday: () => ({ on: s.on, off: s.off, set: s.set }) }));
vi.mock("../store", () => ({ useFern: () => ({ toast: s.toast }) }));
vi.mock("next/dynamic", () => ({ default: () => () => { s.loaded++; return null; } }));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { HomeCard } from "./home-card";

const show = () => {
  const box = document.createElement("div"), root = createRoot(box);
  flushSync(() => root.render(createElement(HomeCard)));
  flushSync(() => {});
  return drawn(box as never);
};
beforeEach(() => {
  Object.assign(s, { wide: true, on: true, off: false, loaded: 0, idle: null });
  s.set.mockClear();
  s.toast.mockClear();
  Object.assign(document, { readyState: "complete" });
  vi.stubGlobal("requestIdleCallback", (f: () => void) => { s.idle = f; return 1; });
  vi.stubGlobal("cancelIdleCallback", () => {});
  Object.assign(window, { requestIdleCallback, cancelIdleCallback });
});

it("loads the rooms only once the page is quiet", async () => {
  show();
  await vi.waitFor(() => expect(s.idle).not.toBeNull());
  expect(s.loaded).toBe(0);
  flushSync(() => s.idle!());
  expect(s.loaded).toBeGreaterThan(0);
});
it.each([["in the phone layout", { wide: false }], ["when it is hidden", { on: false }], ["when Virtual Home is switched off", { off: true }]])("shows and loads nothing %s", async (_, change) => {
  Object.assign(s, change);
  expect(show()).toEqual([]);
  await new Promise((r) => setTimeout(r, 20));
  if (s.idle) flushSync(() => s.idle!());
  expect(s.loaded).toBe(0);
});
it("hides, and can be undone", () => {
  const button = show().find(({ tag }) => tag === "BUTTON")!;
  (button.props.onClick as () => void)();
  expect(s.set).toHaveBeenLastCalledWith(false);
  (s.toast.mock.calls[0][1] as () => void)();
  expect(s.set).toHaveBeenLastCalledWith(true);
});

/** Every file that comes along with this one, leaving out types and what is imported later with import(). */
function along(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, clause, from] of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(type\s|[^"';]*?from\s*)?[^"';]*["']([^"']+)["']/gm)) {
    if (clause?.startsWith("type")) continue;
    const base = from.startsWith("@/") ? resolve("src", from.slice(2)) : from.startsWith(".") ? join(dirname(file), from) : null;
    const found = base && [base + ".tsx", base + ".ts", join(base, "index.ts"), join(base, "index.tsx")].find(existsSync);
    if (found) along(found, seen);
  }
  return seen;
}
it("keeps the game out of what Today and the phone layout download", () => {
  const game = (file: string) => [...along(resolve("src/components/fern", file))].filter((f) => /virtual-home\/(scene|window|game|draw|art|map|look)\.tsx?$/.test(f));
  expect(game("app/virtual-home/window.tsx").length).toBeGreaterThan(3);
  for (const file of ["app/today.tsx", "app/virtual-home/view.tsx", "app/shell.tsx", "../../app/(app)/layout.tsx"]) expect(game(file)).toEqual([]);
  expect(along(resolve("src/components/fern/app/today.tsx")).size).toBeGreaterThan(20);
});
