import { describe, expect, it } from "vitest";
import { canStand, FRONT, nearestThing, roomAt, ROOMS, SIZE, thingAt, THINGS, TILE, USES } from "./map";
import { cameraFor, clearLine, findPath, step, type Point, type Walker, type Way } from "./walk";

const [bedroom, dev] = ROOMS;
const at = ([x, y]: Point): Walker => ({ x, y, facing: "down", moving: false, path: [] });
const walk = (me: Walker, seconds: number, ...ways: Way[]) => {
  for (let i = 0; i < seconds * 60; i++) {
    step(me, new Set(ways), 1 / 60);
    if (!canStand(me.x, me.y)) throw new Error(`Inside something at ${me.x}, ${me.y}`);
  }
};

describe("walking", () => {
  it.each(["up", "down", "left", "right"] as const)("stops at the wall going %s, and stays in the home", (way) => {
    for (const room of ROOMS) walk(at(room.spot), 10, way);
  });
  it("never ends up inside a wall or furniture, whatever keys are held", () => {
    const ways: Way[] = ["up", "down", "left", "right"];
    const me = at(bedroom.spot);
    let seed = 7;
    const next = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < 400; i++) walk(me, 0.4, ways[next(4)], ways[next(4)]);
  });
  it("slides along a wall when walking into it at an angle", () => {
    const me = at([140, 155]);
    walk(me, 0.5, "down", "right");
    expect(me.x).toBeGreaterThan(160);
  });
  it("is no faster at an angle", () => {
    const straight = at(bedroom.spot), angled = at(bedroom.spot);
    walk(straight, 0.3, "right");
    walk(angled, 0.3, "right", "down");
    const far = (me: Walker) => Math.hypot(me.x - bedroom.spot[0], me.y - bedroom.spot[1]);
    expect(far(angled)).toBeCloseTo(far(straight), 1);
  });
  it("faces the way it goes, and drops its path when a key is held", () => {
    const me = at(bedroom.spot);
    me.path = findPath(bedroom.spot, dev.spot);
    walk(me, 0.1, "left");
    expect(me).toMatchObject({ facing: "left", path: [], moving: true });
    walk(me, 0.1);
    expect(me.moving).toBe(false);
  });
});

describe("finding the way", () => {
  it("reaches every room from every other one", () => {
    for (const from of ROOMS) for (const to of ROOMS) {
      const me = at(from.spot);
      me.path = findPath(from.spot, to.spot);
      walk(me, 12);
      expect(me.path).toEqual([]);
      expect(roomAt(me.x, me.y)).toBe(to);
      expect(Math.hypot(me.x - to.spot[0], me.y - to.spot[1])).toBeLessThan(8);
    }
  });
  it("keeps every stretch clear from anywhere, even when the click is on furniture or outside", () => {
    const targets: Point[] = [...THINGS.map((t): Point => [t.x + 8, t.y + 8]), [-50, -50], [SIZE.w + 50, SIZE.h + 50], [200, 100]];
    for (const to of targets) {
      let from: Point = bedroom.spot;
      const path = findPath(from, to);
      expect(path.length).toBeGreaterThan(0);
      for (const p of path) {
        expect(clearLine(from, p)).toBe(true);
        from = p;
      }
    }
  });
});

describe("the map", () => {
  it("lets you walk right up to every piece of furniture", () => {
    const hall = ROOMS.find((r) => r.id === "hall")!;
    for (const { kind, solid } of THINGS) if (solid) {
      const [x, y, w, h] = solid, me = at(hall.spot);
      me.path = findPath(hall.spot, [x + w / 2, y + h / 2]);
      walk(me, 12);
      const far = Math.hypot(Math.max(x - me.x, 0, me.x - x - w), Math.max(y - me.y, 0, me.y - y - h));
      expect(far, `${kind} at ${x}, ${y}`).toBeLessThan(14);
    }
  });
  it("has room to stand at every room's spot, and all furniture inside a room", () => {
    for (const r of ROOMS) expect(canStand(...r.spot)).toBe(true);
    for (const { solid: s } of THINGS) if (s) {
      expect(roomAt(s[0], s[1])).not.toBeNull();
      expect(roomAt(s[0] + s[2] - 1, s[1] + s[3] - 1)).toBe(roomAt(s[0], s[1]));
    }
  });
  it("knows a doorway is not a room", () => expect(roomAt(7 * TILE, 11.5 * TILE)).toBeNull());
});

describe("the camera", () => {
  const view = { w: 1000, h: 500, density: 1 };
  it("shows a little of the yard at its edges, no more, and follows in between", () => {
    const left = cameraFor(view, { x: 20, y: 20 }, false), right = cameraFor(view, { x: SIZE.w - 20, y: SIZE.h + 20 }, false);
    expect(left).toMatchObject({ x: -40, y: -40 });
    expect(right.x + view.w / right.zoom).toBeCloseTo(SIZE.w + 40);
    expect(right.y + view.h / right.zoom).toBeCloseTo(SIZE.h + FRONT + 40);
    expect(cameraFor(view, { x: 200, y: 100 }, false).x).toBeGreaterThan(0);
  });
  it("fits all of the home on the whole map, wherever the character is", () => {
    for (const size of [view, { w: 400, h: 900, density: 2 }]) {
      const cam = cameraFor(size, { x: 20, y: 60 }, true);
      expect(SIZE.w * cam.zoom).toBeLessThanOrEqual(size.w);
      expect((SIZE.h + FRONT) * cam.zoom).toBeLessThanOrEqual(size.h);
      expect(cam).toEqual(cameraFor(size, { x: 350, y: 150 }, true));
    }
  });
});

describe("things you can use", () => {
  it.each(USES)("the $name is within reach once you walk to it, and a click on it finds it", ({ id, spot, area }) => {
    for (const room of ROOMS) {
      const me = at(room.spot);
      expect(nearestThing(me.x, me.y)).toBeNull();
      me.path = findPath(room.spot, spot);
      walk(me, 12);
      expect(nearestThing(me.x, me.y)).toBe(id);
    }
    expect(thingAt(area[0] + 1, area[1] + 1)?.id).toBe(id);
    expect(thingAt(area[0] - 1, area[1])).toBeNull();
  });
});
