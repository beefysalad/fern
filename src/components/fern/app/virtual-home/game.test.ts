import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startGame, type Frame, type Place } from "./game";
import { ROOMS } from "./map";

type Listen = Record<string, (e: object) => void>;
const events = () => {
  const on: Listen = {};
  return { on, addEventListener: (t: string, f: (e: object) => void) => { on[t] = f; }, removeEventListener: (t: string) => { delete on[t]; } };
};
let page: ReturnType<typeof events> & { hidden: boolean };
let canvas: ReturnType<typeof events> & { width: number; height: number; clientWidth: number; clientHeight: number; getBoundingClientRect: () => object };
let queue: ((now: number) => void) | null, now: number, resize: () => void, frames: Frame[], watching: boolean;
const onRoom = vi.fn(), onWalk = vi.fn();

const run = (seconds: number) => {
  for (let i = 0; i < seconds * 60 && queue; i++) {
    const f = queue;
    queue = null;
    f((now += 1000 / 60));
  }
};
const key = (k: string, more = {}) => ({ key: k, preventDefault: vi.fn(), ...more });
const start = (from?: Place) => {
  const game = startGame({ from, canvas: canvas as unknown as HTMLCanvasElement, draw: (f) => frames.push(structuredClone(f)), calm: () => false, onRoom, onWalk });
  resize();
  run(1);
  return game;
};
const me = () => frames.at(-1)!.me;

beforeEach(() => {
  page = { ...events(), hidden: false };
  canvas = { ...events(), width: 0, height: 0, clientWidth: 1000, clientHeight: 500, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000 }) };
  [queue, now, frames, watching] = [null, 1000, [], false];
  onRoom.mockClear();
  onWalk.mockClear();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => { queue = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { queue = null; });
  vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { resize = f; } observe() { watching = true; } disconnect() { watching = false; } });
});
afterEach(() => vi.unstubAllGlobals());

it("walks while a key is held on the canvas, then stops drawing once it is still", () => {
  start();
  const from = me().x;
  canvas.on.keydown(key("D"));
  run(0.3);
  expect(me().x).toBeGreaterThan(from + 15);
  canvas.on.keyup(key("d"));
  run(5);
  expect(me().moving).toBe(false);
  expect(queue).toBeNull();
  expect(page.on.keydown).toBeUndefined();
});

it("leaves shortcuts and other keys to Fern", () => {
  start();
  for (const e of [key("d", { ctrlKey: true }), key("a", { metaKey: true }), key("k"), key("Tab")]) {
    canvas.on.keydown(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  }
  expect(queue).toBeNull();
});

it("lets go of held keys when it loses focus", () => {
  start();
  canvas.on.keydown(key("ArrowRight"));
  run(0.1);
  canvas.on.blur({});
  run(3);
  expect(queue).toBeNull();
});

it("goes to a room when asked, and says so once on arrival", () => {
  const game = start();
  game.goTo(ROOMS[1].spot);
  run(12);
  expect(onRoom.mock.calls).toEqual([[ROOMS[1]]]);
  expect(me().path).toEqual([]);
});

it("walks to where you click", () => {
  start();
  const { camera } = frames.at(-1)!;
  canvas.on.pointerdown({ button: 0, clientX: (140 - camera.x) * camera.zoom, clientY: (130 - camera.y) * camera.zoom });
  run(3);
  expect(Math.hypot(me().x - 140, me().y - 130)).toBeLessThan(8);
});

it("does not draw while the page is hidden, and carries on afterwards", () => {
  const game = start();
  game.goTo(ROOMS[1].spot);
  run(0.2);
  page.hidden = true;
  page.on.visibilitychange({});
  expect(queue).toBeNull();
  game.goTo(ROOMS[1].spot);
  expect(queue).toBeNull();
  page.hidden = false;
  page.on.visibilitychange({});
  run(12);
  expect(onRoom).toHaveBeenCalledTimes(1);
});

it("leaves nothing running or listening once stopped, and can start again", () => {
  const game = start();
  canvas.on.keydown(key("d"));
  game.stop();
  expect(queue).toBeNull();
  expect(watching).toBe(false);
  expect([Object.keys(canvas.on), Object.keys(page.on)]).toEqual([[], []]);
  start();
  expect(me()).toMatchObject({ x: ROOMS[0].spot[0], moving: false });
});

it("carries on from where it was left, without announcing the room again", () => {
  const first = start();
  first.setWholeMap(true);
  first.goTo(ROOMS[1].spot);
  run(12);
  const { x, y, facing } = me();
  onRoom.mockClear();
  start(first.stop());
  expect(me()).toMatchObject({ x, y, facing });
  expect(frames.at(-1)!.wholeMap).toBe(true);
  expect(onRoom).not.toHaveBeenCalled();
});
