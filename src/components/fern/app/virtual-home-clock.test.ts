import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const s = vi.hoisted(() => ({ zone: "Asia/Manila" as string | null }));
vi.mock("../hooks/account", () => ({ useAccountDay: () => ({ preferences: { data: s.zone ? { timeZone: s.zone } : undefined } }) }));

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Clock } from "./virtual-home/clock";

const show = () => {
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(createElement(Clock)));
  return () => drawn(box as never).filter((e) => e.tag === "TIME").map((e) => e.props.children);
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  s.zone = "Asia/Manila";
  vi.useFakeTimers({ now: new Date("2026-12-25T14:46:50Z") });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("shows the time in the person's own zone, and turns over with the minute", async () => {
  let time = () => [] as unknown[];
  await act(async () => { time = show(); });
  expect(time()).toEqual(["10:46 PM"]);
  await act(async () => { vi.advanceTimersByTime(10_000); });
  expect(time()).toEqual(["10:47 PM"]);
});
it("shows nothing until the zone is known", async () => {
  s.zone = null;
  let time = () => [] as unknown[];
  await act(async () => { time = show(); });
  expect(time()).toEqual([]);
});
