import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PLAIN_DAY } from "./day";
import { bodyOf } from "./draw";
import { startGame, type Frame, type Place } from "./game";
import { roomAt, ROOMS, USES } from "./map";
import type { Camera } from "./walk";

const HALL = ROOMS.find((r) => r.id === "hall")!;
type Listen = Record<string, (e: object) => void>;
const events = () => {
  const on: Listen = {};
  return { on, addEventListener: (t: string, f: (e: object) => void) => { on[t] = f; }, removeEventListener: (t: string) => { delete on[t]; } };
};
let page: ReturnType<typeof events> & { hidden: boolean };
let canvas: ReturnType<typeof events> & { width: number; height: number; clientWidth: number; clientHeight: number; getBoundingClientRect: () => object };
let queue: ((now: number) => void) | null, now: number, resize: () => void, frames: Frame[], watching: boolean;
const onRoom = vi.fn(), onWalk = vi.fn(), onNear = vi.fn(), onUse = vi.fn(), onYou = vi.fn();
let calm = false;

const run = (seconds: number) => {
  for (let i = 0; i < seconds * 60 && queue; i++) {
    const f = queue;
    queue = null;
    f((now += 1000 / 60));
  }
};
const key = (k: string, more = {}) => ({ key: k, preventDefault: vi.fn(), ...more });
const start = (from?: Place, shown?: () => Camera | null) => {
  const game = startGame({ from, shown, canvas: canvas as unknown as HTMLCanvasElement, draw: (f) => frames.push(structuredClone(f)), calm: () => calm, onRoom, onWalk, onNear, onUse, onYou });
  resize();
  run(1);
  return game;
};
const me = () => frames.at(-1)!.me;

beforeEach(() => {
  page = { ...events(), hidden: false };
  canvas = { ...events(), width: 0, height: 0, clientWidth: 1000, clientHeight: 500, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000 }) };
  [queue, now, frames, watching] = [null, 1000, [], false];
  for (const f of [onRoom, onWalk, onNear, onUse, onYou]) f.mockClear();
  calm = false;
  vi.useFakeTimers();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => { queue = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { queue = null; });
  vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { resize = f; } observe() { watching = true; } disconnect() { watching = false; } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("walks to the spot you see, also while the view is still moving", () => {
  let seen: Camera | null = null;
  start(undefined, () => seen);
  const [x, y] = ROOMS[0].spot, to = [x + 16, y];
  seen = { zoom: 2, x: x - 100, y: y - 100 };
  canvas.on.pointerdown({ button: 0, clientX: (to[0] - seen.x) * 2, clientY: (to[1] - seen.y) * 2 });
  run(3);
  expect(Math.abs(me().x - to[0])).toBeLessThan(9);
  expect(roomAt(me().x, me().y)?.id).toBe(ROOMS[0].id);
});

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
  expect(onRoom.mock.calls).toEqual([[HALL], [ROOMS[1]]]);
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
  expect(onRoom).toHaveBeenCalledTimes(2);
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

it("uses what is in reach with E, once per press, and nothing when nothing is", () => {
  const game = start();
  canvas.on.keydown(key("e"));
  expect(onUse).not.toHaveBeenCalled();
  game.goTo(USES[0].spot);
  run(5);
  expect(onNear.mock.calls).toEqual([["bed", null]]);
  canvas.on.keydown(key("E"));
  canvas.on.keydown(key("e", { repeat: true }));
  canvas.on.keydown(key("e", { metaKey: true }));
  expect(onUse.mock.calls).toEqual([["bed"]]);
  game.goTo(ROOMS[0].spot);
  run(5);
  expect(onNear).toHaveBeenLastCalledWith(null, "bed");
});

it("walks over and opens it when you click it or press its button", () => {
  const game = start();
  const { camera } = frames.at(-1)!;
  canvas.on.pointerdown({ button: 0, clientX: (44 - camera.x) * camera.zoom, clientY: (70 - camera.y) * camera.zoom });
  expect(onUse).toHaveBeenLastCalledWith("bed");
  run(5);
  expect(frames.at(-1)!.near).toBe("bed");
  game.visit("pc");
  expect(onUse).toHaveBeenLastCalledWith("pc");
  run(12);
  expect(frames.at(-1)!).toMatchObject({ near: "pc", resting: null });
});

it("stays with what you asked for on the way there, even where the way leads around it", () => {
  for (const room of ROOMS) for (const { id } of USES) {
    const game = start({ x: room.spot[0], y: room.spot[1], facing: "down", wholeMap: false, rest: null });
    onNear.mockClear();
    game.visit(id);
    run(14);
    expect(onNear.mock.calls.filter(([, before]) => before === id), `${id} from ${room.name}`).toEqual([]);
    expect(frames.at(-1)!.near).toBe(id);
    game.stop();
  }
});

it("shows the whole TV to someone on the sofa", () => {
  const game = start(), tv = USES.find((u) => u.id === "tv")!;
  game.rest("tv");
  run(14);
  const { camera, resting } = frames.at(-1)!;
  expect(resting).toBe("tv");
  expect(camera.y).toBeLessThanOrEqual(tv.area[1]);
  expect(camera.y + canvas.height / camera.zoom).toBeGreaterThan(tv.seat![1] + tv.seat![3]);
});

it("rests only once it is there, moves slowly while resting, and gets up on a step", () => {
  const game = start();
  game.rest("bed");
  run(0.1);
  expect(frames.at(-1)!.resting).toBeNull();
  run(5);
  expect(frames.at(-1)!.resting).toBe("bed");
  expect(queue).toBeNull();
  const drawnSoFar = frames.length;
  for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(500); run(1); }
  expect(frames.length - drawnSoFar).toBeLessThan(10);
  expect(frames.at(-1)!.beat).toBeGreaterThan(2);
  canvas.on.keydown(key("s"));
  run(0.2);
  expect(frames.at(-1)!.resting).toBeNull();
});

it.each(["bed", "pc", "tv", "chair", "deck"] as const)("says it rests on the %s only once it is there", (id) => {
  const game = start();
  game.rest(id);
  expect(game.resting()).toBeNull();
  run(14);
  expect(game.resting()).toBe(id);
});

it("gets up where it is, and keeps still with less motion", () => {
  calm = true;
  const game = start();
  game.rest("pc");
  run(12);
  expect(frames.at(-1)!.resting).toBe("pc");
  vi.advanceTimersByTime(5000);
  expect(queue).toBeNull();
  const { x, y } = me();
  game.rise();
  run(1);
  expect(frames.at(-1)!).toMatchObject({ resting: null, me: { x, y } });
  expect(game.place()).toMatchObject({ x, y, rest: null });
});

it("is still asleep when you come back, and leaves no timer behind", () => {
  const first = start();
  first.rest("bed");
  run(5);
  const left = first.stop();
  expect(vi.getTimerCount()).toBe(0);
  start(left);
  expect(frames.at(-1)!.resting).toBe("bed");
});

it("opens the desk of an assistant you click, without walking there", () => {
  const game = start({ x: 296, y: 126, facing: "down", wholeMap: false, rest: null });
  game.setMates([{ desk: "left", look: "claude", busy: false }]);
  run(1);
  const { mates, camera } = frames.at(-1)!, before = { ...me() }, scale = 1000 / canvas.width;
  onWalk.mockClear();
  canvas.on.pointerdown({ button: 0, clientX: (mates[0].x - camera.x) * camera.zoom * scale, clientY: (mates[0].y - 12 - camera.y) * camera.zoom * scale });
  run(1);
  expect(onUse).toHaveBeenLastCalledWith("left");
  expect(onWalk).not.toHaveBeenCalled();
  expect(me()).toMatchObject({ x: before.x, y: before.y });
});

it("lets an assistant stroll now and then, only in view and never with less motion", () => {
  const free = [{ desk: "left", look: "claude", busy: false }] as const;
  const moved = (from: Place) => {
    const game = start(from);
    game.setMates(free);
    run(1);
    expect(queue).toBeNull();
    const seen = frames.length;
    vi.advanceTimersByTime(9100);
    run(0.2);
    game.stop();
    return frames.length > seen;
  };
  const office: Place = { x: 296, y: 126, facing: "down", wholeMap: false, rest: null };
  expect(moved(office)).toBe(true);
  expect(moved({ ...office, x: 108 })).toBe(false);
  calm = true;
  expect(moved(office)).toBe(false);
});

/** Presses a point in the home. */
const press = (x: number, y: number) => {
  const { camera } = frames.at(-1)!, scale = 1000 / canvas.width;
  canvas.on.pointerdown({ button: 0, clientX: (x - camera.x) * camera.zoom * scale, clientY: (y - camera.y) * camera.zoom * scale });
};
it("says so when you press your own character, standing or seated, and does not walk", () => {
  const game = start();
  onWalk.mockClear();
  press(me().x, me().y - 12);
  expect(onYou).toHaveBeenCalledOnce();
  game.rest("pc");
  run(14);
  const at = bodyOf(me(), "pc");
  press(at.x, at.y - 12);
  expect(onYou).toHaveBeenCalledTimes(2);
  expect([onWalk, onUse].map((f) => f.mock.calls.length)).toEqual([0, 0]);
  press(at.x + 60, at.y + 20);
  expect(onYou).toHaveBeenCalledTimes(2);
});
it("still opens the bed when you press it asleep", () => {
  const game = start();
  game.rest("bed");
  run(8);
  const at = bodyOf(me(), "bed");
  press(at.x, at.y - 12);
  expect(onYou).not.toHaveBeenCalled();
  expect(onUse).toHaveBeenCalledWith("bed");
});
it("keeps a slow beat while music plays, without moving, and is still again after", () => {
  const game = start(), { x, y } = me();
  run(3);
  expect(queue).toBeNull();
  game.setPlaying(true);
  run(1);
  const { beat } = frames.at(-1)!;
  for (let i = 0; i < 3; i++) { vi.advanceTimersByTime(500); run(1); }
  expect(frames.at(-1)!).toMatchObject({ playing: true, beat: beat + 3, me: { x, y } });
  game.setPlaying(false);
  run(1);
  vi.advanceTimersByTime(5000);
  expect([queue, frames.at(-1)!.playing]).toEqual([null, false]);
});

const pet = () => frames.at(-1)!.pet!;
it("lets the pet go its own way, now and then, and never because you walk", () => {
  const game = start();
  game.setPet("cat");
  run(1);
  const { x, y } = pet();
  canvas.on.keydown(key("d"));
  run(1);
  canvas.on.keyup(key("d"));
  run(2);
  expect([pet().x, pet().y, pet().napping, queue]).toEqual([x, y, true, null]);
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.advanceTimersByTime(7000);
  run(12);
  expect([pet().x, pet().y]).not.toEqual([x, y]);
  expect([pet().napping, queue]).toEqual([false, null]);
  vi.restoreAllMocks();
  game.setPet(null);
  run(1);
  expect(pet()).toBeNull();
});
it("sends the pet to the bed when you sleep, and keeps it there", () => {
  const game = start();
  game.setPet("dog");
  game.rest("bed");
  run(12);
  const at = { x: pet().x, y: pet().y };
  expect(at.x).toBeLessThan(95);
  expect(pet().napping).toBe(true);
  for (let i = 0; i < 200; i++) { vi.advanceTimersByTime(500); run(0.1); }
  expect(pet()).toMatchObject(at);
});
it("shows a heart when you press the pet, and you stay where you are", () => {
  const game = start();
  game.setPet("cat");
  run(1);
  onWalk.mockClear();
  press(pet().x, pet().y - 4);
  run(0.2);
  expect(pet().heart).toBeGreaterThan(1);
  expect([onWalk, onUse, onYou].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  run(4);
  expect([pet().heart, queue]).toEqual([0, null]);
});
it("keeps the pet still when there should be less motion", () => {
  calm = true;
  const game = start();
  game.setPet("cat");
  run(1);
  const { x, y } = pet();
  vi.advanceTimersByTime(300_000);
  run(5);
  expect([pet().x, pet().y, queue]).toEqual([x, y, null]);
});

it("shows your day at once, and stays still after", () => {
  const game = start();
  expect(frames.at(-1)!.day).toEqual(PLAIN_DAY);
  game.setDay({ ...PLAIN_DAY, light: "night", mail: true });
  run(1);
  expect(frames.at(-1)!.day).toMatchObject({ light: "night", mail: true });
  expect(queue).toBeNull();
});
it("opens the plants from where you are when you press any of them", () => {
  start();
  onWalk.mockClear();
  press(26, 140);
  run(0.2);
  expect(onUse.mock.calls).toEqual([["plants"]]);
  expect(onWalk).not.toHaveBeenCalled();
});

it("draws the home in the right place when something changed while the page was hidden", () => {
  Object.assign(canvas, { clientWidth: 0, clientHeight: 0 });
  const game = start({ x: 296, y: 126, facing: "down", wholeMap: true, rest: null });
  game.setDay({ ...PLAIN_DAY, light: "night" });
  run(1);
  expect(frames).toEqual([]);
  Object.assign(canvas, { clientWidth: 1000, clientHeight: 500 });
  resize();
  run(1);
  const { zoom, x, y } = frames.at(-1)!.camera;
  expect([zoom, x, y].every(Number.isFinite)).toBe(true);
  expect(frames.at(-1)!.day.light).toBe("night");
});
