import { expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const shared = vi.hoisted(() => ({ wide: true, loaded: 0 }));
vi.mock("../hooks/wide", () => ({ useWide: () => shared.wide }));
vi.mock("../intro/page-intro", () => ({ PageIntro: () => null }));
vi.mock("./virtual-home/virtual-home.css", () => ({}));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: object) => draw("a", props) };
});
// Stands in for next/dynamic: drawing the part is what starts its download.
vi.mock("next/dynamic", () => ({ default: () => () => { shared.loaded++; return null; } }));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { VirtualHomeView } from "./virtual-home/view";

const show = (wide: boolean) => {
  shared.wide = wide;
  shared.loaded = 0;
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(createElement(VirtualHomeView)));
  return drawn(box as never);
};

it("loads the rooms in the computer layout", () => {
  show(true);
  expect(shared.loaded).toBeGreaterThan(0);
});

it("says it is for computers in the phone layout, links to Today, and never loads the rooms", () => {
  const page = show(false);
  expect(page.filter(({ tag }) => tag === "A").map(({ props }) => props.href)).toEqual(["/today"]);
  expect(page.filter(({ tag }) => tag === "H1").map(({ props }) => props.children)).toEqual(["Virtual Home is for computers"]);
  expect(shared.loaded).toBe(0);
});
