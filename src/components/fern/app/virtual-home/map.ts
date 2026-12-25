/** The home itself, as data: rooms, doorways and furniture. Nothing here draws or knows about Fern. Adding a room is adding a row. */

/** One tile, in the art's own pixels. Every position below is in these pixels unless it says tiles. */
export const TILE = 16;

export type Box = readonly [x: number, y: number, w: number, h: number];
export type RoomId = "bedroom" | "office" | "music" | "lounge" | "library" | "gym" | "hall";
export type Room = {
  id: RoomId;
  name: string;
  /** The floor, in tiles. The two rows of tiles above it are the back wall. */
  floor: Box;
  /** Where the "Go to" button walks to. */
  spot: readonly [x: number, y: number];
};
export type ThingKind =
  | "bed" | "nightstand" | "wardrobe" | "window" | "picture" | "landscape" | "plant" | "palm" | "cactus" | "desk" | "chair" | "whiteboard" | "clock" | "table"
  | "poster" | "speaker" | "deck" | "guitar" | "tv" | "sofa" | "lamp" | "coralChair" | "tealChair" | "violetChair" | "shelf" | "otherShelf" | "lastShelf"
  | "mirror" | "treadmill" | "weights" | "mat" | "ball" | "coats" | "console" | "cups" | "epics" | "rug" | "blueRug" | "pinkRug" | "loungeRug" | "redRug" | "runner";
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
  { id: "bedroom", name: "Bedroom", floor: [1, 3, 11, 7], spot: [108, 126] },
  { id: "office", name: "Office", floor: [13, 3, 11, 7], spot: [296, 126] },
  { id: "music", name: "Music room", floor: [25, 3, 11, 7], spot: [488, 124] },
  { id: "lounge", name: "Lounge", floor: [1, 19, 11, 7], spot: [116, 348] },
  { id: "library", name: "Library", floor: [13, 19, 11, 7], spot: [300, 396] },
  { id: "gym", name: "Gym", floor: [25, 19, 11, 7], spot: [484, 356] },
  { id: "hall", name: "Hallway", floor: [1, 13, 35, 3], spot: [296, 236] },
];

/** Openings in the walls, in tiles. Every room opens onto the hallway. */
export const DOORS: readonly Box[] = [6, 18, 30].flatMap((x): Box[] => [[x, 10, 2, 3], [x, 16, 2, 3]]);

const desk = (x: number): Thing[] => [
  { kind: "desk", x, y: 48, solid: [x, 60, 48, 22], base: 82 },
  { kind: "chair", x: x + 16, y: 83 },
];

export const THINGS: readonly Thing[] = [
  // Bedroom
  { kind: "rug", x: 84, y: 100 },
  { kind: "window", x: 108, y: 18 },
  { kind: "picture", x: 82, y: 20 },
  { kind: "bed", x: 30, y: 46, solid: [30, 56, 32, 39], base: 95 },
  { kind: "nightstand", x: 66, y: 42, solid: [66, 54, 16, 12], base: 66 },
  { kind: "wardrobe", x: 154, y: 26, solid: [154, 52, 32, 16], base: 68 },
  { kind: "plant", x: 20, y: 129, solid: [22, 148, 12, 10], base: 158 },
  // Office
  { kind: "blueRug", x: 256, y: 112 },
  { kind: "clock", x: 244, y: 20 },
  { kind: "whiteboard", x: 268, y: 16 },
  { kind: "epics", x: 326, y: 17 },
  ...desk(216),
  ...desk(272),
  ...desk(328),
  { kind: "table", x: 212, y: 122, solid: [212, 129, 36, 16], base: 146 },
  { kind: "palm", x: 356, y: 108, solid: [361, 146, 14, 11], base: 157 },
  // Music room
  { kind: "pinkRug", x: 444, y: 96 },
  { kind: "poster", x: 416, y: 20 },
  { kind: "poster", x: 556, y: 20 },
  { kind: "speaker", x: 428, y: 38, solid: [428, 56, 20, 14], base: 70 },
  { kind: "deck", x: 460, y: 42, solid: [460, 52, 58, 22], base: 74 },
  { kind: "speaker", x: 530, y: 38, solid: [530, 56, 20, 14], base: 70 },
  { kind: "guitar", x: 408, y: 58, solid: [409, 84, 13, 11], base: 95 },
  { kind: "violetChair", x: 548, y: 112, solid: [548, 121, 24, 17], base: 138 },
  { kind: "plant", x: 408, y: 129, solid: [410, 148, 12, 10], base: 158 },
  // Lounge
  { kind: "loungeRug", x: 24, y: 322 },
  { kind: "window", x: 132, y: 274 },
  { kind: "tv", x: 36, y: 268, solid: [36, 304, 56, 5], base: 309 },
  { kind: "table", x: 48, y: 326, solid: [48, 333, 36, 16], base: 350 },
  { kind: "sofa", x: 39, y: 362, solid: [39, 370, 54, 20], base: 390 },
  { kind: "lamp", x: 95, y: 346, solid: [97, 386, 9, 5], base: 391 },
  { kind: "palm", x: 166, y: 300, solid: [171, 338, 14, 11], base: 349 },
  { kind: "coralChair", x: 140, y: 364, solid: [140, 373, 24, 17], base: 390 },
  // Library
  { kind: "redRug", x: 258, y: 336 },
  { kind: "shelf", x: 209, y: 266, solid: [209, 304, 32, 8], base: 312 },
  { kind: "otherShelf", x: 242, y: 266, solid: [242, 304, 32, 8], base: 312 },
  { kind: "lastShelf", x: 327, y: 266, solid: [327, 304, 32, 8], base: 312 },
  { kind: "plant", x: 364, y: 284, solid: [366, 304, 12, 9], base: 313 },
  { kind: "tealChair", x: 284, y: 338, solid: [284, 347, 24, 17], base: 364 },
  { kind: "lamp", x: 266, y: 328, solid: [268, 368, 9, 5], base: 373 },
  { kind: "table", x: 316, y: 344, solid: [316, 351, 36, 16], base: 368 },
  { kind: "cactus", x: 368, y: 382, solid: [370, 400, 11, 9], base: 409 },
  // Gym
  { kind: "cups", x: 401, y: 274 },
  { kind: "clock", x: 452, y: 276 },
  { kind: "mirror", x: 520, y: 273 },
  { kind: "treadmill", x: 424, y: 296, solid: [424, 306, 32, 39], base: 345 },
  { kind: "weights", x: 508, y: 300, solid: [508, 308, 50, 20], base: 328 },
  { kind: "mat", x: 508, y: 352 },
  { kind: "ball", x: 553, y: 376, solid: [554, 384, 16, 10], base: 394 },
  { kind: "plant", x: 404, y: 382, solid: [406, 401, 12, 10], base: 411 },
  // Hallway
  { kind: "runner", x: 150, y: 217 },
  { kind: "picture", x: 150, y: 182 },
  { kind: "landscape", x: 210, y: 178 },
  { kind: "landscape", x: 400, y: 178 },
  { kind: "console", x: 440, y: 194, solid: [440, 208, 36, 6], base: 217 },
  { kind: "coats", x: 30, y: 196, solid: [31, 232, 14, 6], base: 238 },
  { kind: "cactus", x: 330, y: 186, solid: [332, 208, 11, 6], base: 214 },
  { kind: "plant", x: 548, y: 184, solid: [550, 208, 12, 5], base: 213 },
];

export type UseId = "bed" | "pc" | "tv" | "chair" | "deck" | "treadmill" | "left" | "right" | "board" | "table" | "plants" | "cups" | "books" | "pictures";
/** Furniture that does something. */
export type Use = {
  id: UseId;
  name: string;
  /** What you do with it, when that is not using it. */
  does?: string;
  /** Where a click on it counts. */
  area: Box;
  /** The part you have to be next to. */
  solid: Box;
  /** Where you sit to use it, if that is somewhere else. It counts as the thing itself. */
  seat?: Box;
  /** What to look at while using it, when that is not the character. */
  view?: readonly [x: number, y: number];
  /** Where to stand to use it. */
  spot: readonly [x: number, y: number];
};
export const USES: readonly Use[] = [
  { id: "bed", name: "bed", area: [30, 46, 32, 49], solid: [30, 56, 32, 39], spot: [68, 84] },
  // The middle desk is yours.
  { id: "pc", name: "PC", area: [272, 43, 48, 61], solid: [272, 60, 48, 22], spot: [292, 92] },
  { id: "tv", name: "TV", area: [36, 268, 56, 41], solid: [36, 304, 56, 5], seat: [39, 362, 54, 28], view: [66, 340], spot: [68, 364] },
  { id: "chair", name: "reading chair", area: [284, 338, 24, 27], solid: [284, 347, 24, 17], spot: [296, 372] },
  { id: "deck", name: "music deck", area: [460, 42, 58, 32], solid: [460, 52, 58, 22], spot: [488, 84] },
  { id: "treadmill", name: "treadmill", area: [424, 296, 32, 49], solid: [424, 306, 32, 39], spot: [440, 356] },
  // The desks on either side are for assistants. You stand behind the chair.
  { id: "left", name: "left desk", area: [216, 43, 48, 61], solid: [216, 60, 48, 22], seat: [230, 84, 20, 20], spot: [240, 114] },
  { id: "right", name: "right desk", area: [328, 43, 48, 61], solid: [328, 60, 48, 22], seat: [342, 84, 20, 20], spot: [352, 114] },
  // The desks stand in front of it, so you read it from behind your chair.
  { id: "board", name: "whiteboard", does: "read the whiteboard", area: [268, 16, 54, 27], solid: [284, 106, 16, 2], spot: [292, 108] },
  { id: "table", name: "hallway table", does: "check the hallway table", area: [440, 182, 36, 36], solid: [440, 208, 36, 6], spot: [458, 224] },
  { id: "pictures", name: "pictures", does: "look at the pictures", area: [326, 17, 48, 18], solid: [318, 106, 12, 2], spot: [324, 108] },
  { id: "cups", name: "trophy shelf", does: "look at the trophy shelf", area: [401, 274, 22, 21], solid: [401, 304, 22, 2], spot: [412, 314] },
  { id: "books", name: "finished shelf", does: "look at the finished shelf", area: [327, 266, 32, 46], solid: [327, 304, 32, 8], spot: [342, 322] },
  // One of them stands for all. A click on any other opens the same card from where you are.
  { id: "plants", name: "plants", does: "look at the plants", area: [548, 184, 16, 29], solid: [550, 208, 12, 5], spot: [556, 222] },
];

const inside = ([x, y, w, h]: Box, px: number, py: number) => px >= x && px < x + w && py >= y && py < y + h;

/** The whole home, walls included: one tile of wall past the floors. */
export const SIZE = {
  w: (Math.max(...ROOMS.map((r) => r.floor[0] + r.floor[2])) + 1) * TILE,
  h: (Math.max(...ROOMS.map((r) => r.floor[1] + r.floor[3])) + 1) * TILE,
};

/** How high the outside wall is, under the lowest rooms. */
export const FRONT = 26;

/** The room a point is in, or null in a doorway. */
export const roomAt = (x: number, y: number): Room | null => ROOMS.find((r) => inside(r.floor, x / TILE, y / TILE)) ?? null;

/** What a click at this point uses. */
export const thingAt = (x: number, y: number): Use | null => USES.find((u) => inside(u.area, x, y) || (u.seat && inside(u.seat, x, y))) ?? null;

const PLANTS = THINGS.filter((t) => t.kind === "plant" || t.kind === "palm" || t.kind === "cactus");
export const plantAt = (x: number, y: number): boolean => PLANTS.some((t) => inside(t.kind === "palm" ? [t.x, t.y, 24, 48] : [t.x, t.y, 16, 29], x, y));

/** What pressing E or its button does, such as "use the PC". */
export const doing = (use: Use): string => use.does ?? `use the ${use.name}`;
export const capital = (words: string): string => words[0].toUpperCase() + words.slice(1);

/** How close feet have to be to use something. */
const REACH = 14;

/** What someone standing here can use: the closest thing within reach. */
export function nearestThing(x: number, y: number): UseId | null {
  let near: UseId | null = null, least = REACH;
  for (const { id, solid, seat } of USES) for (const [bx, by, w, h] of seat ? [solid, seat] : [solid]) {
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
