/** The home itself, as data: rooms, doorways and furniture. Nothing here draws or knows about Fern. Adding a room is adding a row. */

/** One tile, in the art's own pixels. Every position below is in these pixels unless it says tiles. */
export const TILE = 16;

export type Box = readonly [x: number, y: number, w: number, h: number];
export type Room = {
  id: string;
  name: string;
  /** The floor, in tiles. The two rows of tiles above it are the back wall. */
  floor: Box;
  /** Where the "Go to" button walks to. */
  spot: readonly [x: number, y: number];
  colors: { floor: string; seam: string; wall: string };
};
export type ThingKind = "bed" | "nightstand" | "wardrobe" | "window" | "picture" | "plant" | "desk" | "chair" | "whiteboard" | "table" | "rug";
export type Thing = {
  kind: ThingKind;
  x: number;
  y: number;
  /** The part you cannot walk through. */
  solid?: Box;
  /** Whoever stands above this line is behind it. Without one, it is flat on the floor or the wall. */
  base?: number;
};

export const ROOMS: readonly Room[] = [
  { id: "bedroom", name: "Bedroom", floor: [1, 3, 11, 8], spot: [108, 126], colors: { floor: "#8f82c9", seam: "#8276ba", wall: "#544d84" } },
  { id: "dev", name: "Dev room", floor: [13, 3, 11, 8], spot: [296, 126], colors: { floor: "#bf8a5f", seam: "#ac7950", wall: "#38506c" } },
];

/** Openings in the walls, in tiles. */
export const DOORS: readonly Box[] = [[12, 6, 1, 2]];

const desk = (x: number): Thing[] => [
  { kind: "desk", x, y: 46, solid: [x, 60, 48, 20], base: 80 },
  { kind: "chair", x: x + 16, y: 82 },
];

export const THINGS: readonly Thing[] = [
  { kind: "rug", x: 72, y: 104 },
  { kind: "window", x: 104, y: 18 },
  { kind: "picture", x: 72, y: 20 },
  { kind: "bed", x: 28, y: 50, solid: [28, 58, 32, 40], base: 98 },
  { kind: "nightstand", x: 64, y: 46, solid: [64, 56, 16, 12], base: 68 },
  { kind: "wardrobe", x: 152, y: 28, solid: [152, 52, 32, 16], base: 68 },
  { kind: "plant", x: 20, y: 146, solid: [22, 164, 12, 10], base: 174 },
  { kind: "rug", x: 260, y: 108 },
  { kind: "whiteboard", x: 270, y: 17 },
  ...desk(222),
  ...desk(272),
  ...desk(322),
  { kind: "table", x: 216, y: 140, solid: [216, 148, 36, 16], base: 164 },
  { kind: "plant", x: 364, y: 146, solid: [366, 164, 12, 10], base: 174 },
];

export type UseId = "bed" | "pc";
/** Furniture that does something. */
export type Use = {
  id: UseId;
  name: string;
  /** Where a click on it counts. */
  area: Box;
  /** The part you have to be next to. */
  solid: Box;
  /** Where to stand to use it. */
  spot: readonly [x: number, y: number];
};
export const USES: readonly Use[] = [
  { id: "bed", name: "bed", area: [28, 50, 32, 48], solid: [28, 58, 32, 40], spot: [68, 84] },
  // The first desk is yours.
  { id: "pc", name: "PC", area: [222, 44, 48, 53], solid: [222, 60, 48, 20], spot: [244, 92] },
];

const inside = ([x, y, w, h]: Box, px: number, py: number) => px >= x && px < x + w && py >= y && py < y + h;

/** The whole home, walls included: one tile of wall past the floors. */
export const SIZE = {
  w: (Math.max(...ROOMS.map((r) => r.floor[0] + r.floor[2])) + 1) * TILE,
  h: (Math.max(...ROOMS.map((r) => r.floor[1] + r.floor[3])) + 1) * TILE,
};

/** The room a point is in, or null in a doorway. */
export const roomAt = (x: number, y: number): Room | null => ROOMS.find((r) => inside(r.floor, x / TILE, y / TILE)) ?? null;

/** What a click at this point uses. */
export const thingAt = (x: number, y: number): Use | null => USES.find((u) => inside(u.area, x, y)) ?? null;

/** How close feet have to be to use something. */
const REACH = 14;

/** What someone standing here can use: the closest thing within reach. */
export function nearestThing(x: number, y: number): UseId | null {
  let near: UseId | null = null, least = REACH;
  for (const { id, solid: [bx, by, w, h] } of USES) {
    const far = Math.hypot(Math.max(bx - x, 0, x - bx - w), Math.max(by - y, 0, y - by - h));
    if (far <= least) [near, least] = [id, far];
  }
  return near;
}

const isFloor = (x: number, y: number) => [...ROOMS.map((r) => r.floor), ...DOORS].some((b) => inside(b, Math.floor(x / TILE), Math.floor(y / TILE)));

/** Whether someone can stand with their feet here. Feet take up a small box, not a point. */
export function canStand(x: number, y: number): boolean {
  const l = x - 5, t = y - 5, r = x + 5, b = y + 1;
  if (![l, r].every((px) => [t, b].every((py) => isFloor(px, py)))) return false;
  return !THINGS.some(({ solid: s }) => s && l < s[0] + s[2] && r > s[0] && t < s[1] + s[3] && b > s[1]);
}
