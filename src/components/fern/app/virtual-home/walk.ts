/** How the character and the camera move. Pure: no canvas, no React, no clock of its own. */
import { canStand, FRONT, SIZE } from "./map";

export type Point = readonly [x: number, y: number];
export type Facing = "down" | "up" | "right" | "left";
export type Walker = { x: number; y: number; facing: Facing; moving: boolean; path: Point[] };
export type Way = "up" | "down" | "left" | "right";
export type Camera = { zoom: number; x: number; y: number };

/** Art pixels per second. */
const SPEED = 88;

const CELL = 8;
const COLS = Math.ceil(SIZE.w / CELL);
const middle = (i: number): Point => [(i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2];
const OPEN = Array.from({ length: COLS * Math.ceil(SIZE.h / CELL) }, (_, i) => canStand(...middle(i)));

function nearestOpen(x: number, y: number): number {
  let best = -1, least = Infinity;
  OPEN.forEach((open, i) => {
    if (!open) return;
    const [cx, cy] = middle(i);
    const d = (cx - x) ** 2 + (cy - y) ** 2;
    if (d < least) [best, least] = [i, d];
  });
  return best;
}

/** A free place a step away from someone. */
export const canStandNear = ({ x, y }: { x: number; y: number }): Point => middle(nearestOpen(x + 20, y + 4));

/** Whether a straight walk between two points stays clear. */
export function clearLine([ax, ay]: Point, [bx, by]: Point): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
  for (let i = 0; i <= steps; i++) if (!canStand(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps)) return false;
  return true;
}

/** The points to walk through to get as close to the target as there is room for. Empty when there is no way. */
export function findPath(from: Point, to: Point): Point[] {
  const start = nearestOpen(...from), end = nearestOpen(...to);
  const cameFrom = new Map([[start, start]]);
  const queue = [start];
  for (let i = 0; i < queue.length && !cameFrom.has(end); i++) {
    const c = queue[i], col = c % COLS;
    for (const n of [col > 0 ? c - 1 : -1, col < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) {
      if (OPEN[n] && !cameFrom.has(n)) {
        cameFrom.set(n, c);
        queue.push(n);
      }
    }
  }
  if (!cameFrom.has(end)) return [];
  const cells: Point[] = [middle(end)];
  for (let c = end; c !== start; c = cameFrom.get(c)!) cells.unshift(middle(cameFrom.get(c)!));
  // Cut the corners: from each point, go straight to the furthest one in clear view.
  const path: Point[] = [];
  let at = from;
  for (let i = 0; i < cells.length; ) {
    let far = i;
    for (let j = i + 1; j < cells.length; j++) if (clearLine(at, cells[j])) far = j;
    path.push(cells[far]);
    at = cells[far];
    i = far + 1;
  }
  return path;
}

const facingOf = (dx: number, dy: number): Facing => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");

/** Moves the walker for `dt` seconds. Held keys win over a path, and drop it. */
export function step(me: Walker, held: ReadonlySet<Way>, dt: number): void {
  const dx = Number(held.has("right")) - Number(held.has("left"));
  const dy = Number(held.has("down")) - Number(held.has("up"));
  me.moving = false;
  if (dx || dy) {
    me.path = [];
    const reach = (SPEED * dt) / Math.hypot(dx, dy);
    // Each way on its own, so walking into a wall at an angle slides along it.
    if (dx && canStand(me.x + dx * reach, me.y)) me.x += dx * reach;
    if (dy && canStand(me.x, me.y + dy * reach)) me.y += dy * reach;
    me.facing = dx ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    me.moving = true;
    return;
  }
  let left = SPEED * dt;
  while (me.path.length && left > 0) {
    const [tx, ty] = me.path[0];
    const gx = tx - me.x, gy = ty - me.y, far = Math.hypot(gx, gy);
    if (far > 0.5) me.facing = facingOf(gx, gy);
    if (far <= left) {
      [me.x, me.y] = [tx, ty];
      me.path.shift();
    } else {
      me.x += (gx / far) * left;
      me.y += (gy / far) * left;
    }
    left -= far;
    me.moving = true;
  }
}

/** How much of the yard you see past the walls. */
const PAST = 40;
/** Keeps the view on the home and the edge of its yard, or centres them when the view is larger. */
const hold = (centre: number, view: number, full: number) => (view >= full + PAST * 2 ? (full - view) / 2 : Math.max(-PAST, Math.min(full + PAST - view, centre - view / 2)));

/** Where the camera wants to be, for a canvas of this many real pixels. `density` is the screen's pixels per CSS pixel. */
export function cameraFor(view: { w: number; h: number; density: number }, me: { x: number; y: number }, wholeMap: boolean): Camera {
  const fit = Math.min(view.w / (SIZE.w + PAST * 2), view.h / (SIZE.h + FRONT + PAST * 2));
  const close = Math.round(Math.min(view.w / 250, view.h / 140) * 2) / 2;
  const zoom = wholeMap ? fit : Math.max(fit, close, 1.5 * view.density);
  return { zoom, x: hold(me.x, view.w / zoom, SIZE.w), y: hold(me.y - 12, view.h / zoom, SIZE.h + FRONT) };
}
