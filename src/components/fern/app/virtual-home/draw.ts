/** Draws the home: puts the pieces, the rooms and the character together. */
import { DOORWAY, fill, INK, LOOKS, PIECES, WOOD, type Pen, type State } from "./art";
import { PLAIN_DAY } from "./day";
import type { Frame } from "./game";
import { capital, doing, DOORS, ROOMS, SIZE, THINGS, TILE, USES, type Thing, type ThingKind, type UseId } from "./map";
import { isTyping, type Mate } from "./mates";
import { drawPet } from "./pet";
import type { Facing, Walker } from "./walk";
import { EDGE, GRASS, lightRooms, lightYard, paintFront, paintYard, YARD } from "./yard";

function piece(c: Pen, { kind, x, y }: Thing, state: State) {
  c.save();
  c.translate(x, y);
  PIECES[kind](c, state);
  c.restore();
}
const STILL: State = { on: false, asleep: null, beat: 0, day: PLAIN_DAY };
/** On the wall, but they change with your day, so they are drawn in every frame. */
const LIVE = THINGS.filter((t) => ["window", "whiteboard", "cups", "epics"].includes(t.kind));

/** Everything that never changes: the yard, walls, floors and what lies flat on them. Drawn once, then copied into every frame. */
export function paintHome(): HTMLCanvasElement {
  const home = document.createElement("canvas");
  [home.width, home.height] = [SIZE.w + YARD.x * 2, SIZE.h + YARD.y * 2];
  const c = home.getContext("2d")!;
  c.translate(YARD.x, YARD.y);
  paintYard(c);
  paintFront(c);
  fill(c, EDGE, 0, 0, SIZE.w, SIZE.h);
  fill(c, "#7c86a3", 1, 1, SIZE.w - 2, SIZE.h - 2);
  fill(c, "#98a2bd", 1, 1, SIZE.w - 2, 2, 1, 1, 2, SIZE.h - 2);
  for (const { id, floor } of ROOMS) {
    const [x, y, w, h] = floor.map((n) => n * TILE), look = LOOKS[id];
    fill(c, EDGE, x - 1, y - 33, w + 2, h + 34);
    fill(c, look.wall, x, y - 32, w, 32);
    look.paper(c, x, y - 32, w);
    fill(c, look.cap, x, y - 32, w, 2);
    // The skirting board, and the shadow the wall throws on the floor.
    fill(c, "#f0e6da", x, y - 5, w, 5);
    fill(c, "#fffaf2", x, y - 5, w, 1);
    fill(c, "#b8a99c", x, y - 1, w, 1);
    look.floor(c, x, y, w, h);
    fill(c, "#4a3f6018", x, y, w, 4, x, y, 2, h);
  }
  for (const [x, y, w, h] of DOORS.map((d) => d.map((n) => n * TILE))) {
    DOORWAY(c, x, y, w, h);
    fill(c, EDGE, x - 4, y - 1, 4, h + 2, x + w, y - 1, 4, h + 2);
    fill(c, WOOD.light, x - 3, y, 2, h, x + w + 1, y, 2, h);
    fill(c, WOOD.bright, x - 3, y, 1, h, x + w + 1, y, 1, h);
    fill(c, "#1a102422", x, y, w, 3);
    // A doormat.
    fill(c, "#b98593", x + 5, y + 20, 22, 9);
    fill(c, "#f0cdb8", x + 6, y + 21, 20, 1, x + 6, y + 27, 20, 1);
  }
  for (const t of THINGS) if (t.base === undefined && !LIVE.includes(t)) piece(c, t, STILL);
  return home;
}

const first = (kind: ThingKind) => THINGS.find((t) => t.kind === kind)!;
const BED = first("bed"), WINDOW = first("window"), TV = first("tv"), SOFA = first("sofa"), CHAIR = first("tealChair"), DECK = first("deck");
const PC = THINGS.find((t) => t.kind === "desk" && t.x === USES.find((u) => u.id === "pc")!.solid[0])!;

/** Night in the bedroom, with a Z that rises from the bed. */
function night(c: Pen, state: State, { beat, calm, day }: Frame) {
  piece(c, WINDOW, state);
  for (const n of calm ? [1] : [beat % 4, (beat + 2) % 4]) {
    const x = BED.x + 27 + n * 2, y = BED.y + 2 - n * 5;
    fill(c, "#ffffff", x, y, 4, 1, x + 2, y + 1, 1, 1, x + 1, y + 2, 1, 1, x, y + 3, 4, 1);
  }
  const [x, y, w, h] = ROOMS[0].floor.map((n) => n * TILE);
  fill(c, day.light === "night" ? "#0b0a2a40" : "#0b0a2a70", x, y - 32, w, h + 32);
}

/** What gives light after dark. */
const LAMPS = THINGS.filter((t) => t.kind === "lamp" || t.kind === "nightstand").map(({ kind, x, y }) => ({ kind, x: x + 8, y: y + 6, reach: 30 }));

const DESK = { left: THINGS.find((t) => t.kind === "desk" && t.x === 216)!, right: THINGS.find((t) => t.kind === "desk" && t.x === 328)! };
/** Where each look starts in the sheet of assistants. */
const LOOK = { claude: 0, codex: 96, other: 192 };

/** What is on while the character is there. */
const RUNS: Partial<Record<UseId, Thing>> = { pc: PC, tv: TV, deck: DECK };
/** The poses, by their place in the character sheet: where the feet are, how far forward it is drawn, and which column and row. */
type Pose = { x: number; y: number; base: number; column: number; row: number };
const POSES: Partial<Record<UseId, (beat: number) => Pose>> = {
  // Seen from behind, typing.
  pc: (beat) => ({ x: PC.x + 24, y: PC.y + 52, base: PC.base! + 1, column: 3 + (beat % 2), row: 1 }),
  // Behind the back of the sofa.
  tv: () => ({ x: SOFA.x + 27, y: SOFA.y + 22, base: SOFA.base! - 1, column: 7, row: 1 }),
  // A page turns now and then.
  chair: (beat) => ({ x: CHAIR.x + 12, y: CHAIR.y + 27, base: CHAIR.base! + 0.5, column: 5 + ((beat >> 2) % 2), row: 0 }),
  deck: (beat) => ({ x: DECK.x + 28, y: DECK.y + 50 - (beat % 2), base: DECK.base! + 1, column: 1, row: 1 }),
};

/** Where the character is drawn: the middle of its feet. What it rests on can hold it a little away from where it walked to. */
export function bodyOf(me: { x: number; y: number }, resting: UseId | null): { x: number; y: number } {
  if (resting === "bed") return { x: BED.x + 16, y: BED.y + 32 };
  const pose = resting && POSES[resting]?.(0);
  return pose ? { x: pose.x, y: pose.y } : { x: me.x, y: me.y };
}

const NOTE = [[2, 0, 6, 2], [2, 0, 1, 7], [7, 0, 1, 6], [0, 6, 3, 2], [5, 5, 3, 2]];
/** A note over the character while music plays, in any room. */
function note(c: Pen, { me, resting, beat, calm }: Frame) {
  const { x, y } = bodyOf(me, resting), left = Math.round(x) - 4, top = Math.round(y) - 41 - (calm ? 0 : beat % 2);
  for (const [dx, dy, w, h] of NOTE) fill(c, INK, left + dx - 1, top + dy - 1, w + 2, h + 2);
  for (const [dx, dy, w, h] of NOTE) fill(c, "#ffffff", left + dx, top + dy, w, h);
}

/** Notes that rise from the music deck. */
function notes(c: Pen, beat: number) {
  ["#ffd27d", "#ff9fc0", "#9be3b4"].forEach((color, n) => {
    const up = (beat + n * 3) % 9, x = DECK.x + 6 + n * 20 + (up % 2), y = DECK.y - 2 - up * 3;
    fill(c, color, x, y, 3, 2, x + 2, y - 5, 1, 6, x + 2, y - 5, 3, 1);
  });
}

const ROW: Record<Facing, number> = { down: 0, up: 1, right: 2, left: 2 };
const STEPS = [0, 1, 2, 1];

/** The character sheet has frames of 16 by 32: walking in the first three columns, and one row each for down, up and right. */
function character(c: Pen, sheet: CanvasImageSource, me: Walker, { time, calm }: Frame, top = 0) {
  const x = Math.round(me.x) - 8, y = Math.round(me.y) - 31;
  const column = me.moving && !calm ? STEPS[Math.floor(time * 8) % 4] : 1;
  fill(c, "#4a3f6040", x + 3, y + 29, 10, 3);
  c.save();
  if (me.facing === "left") {
    c.translate(x * 2 + 16, 0);
    c.scale(-1, 1);
  }
  c.drawImage(sheet, column * 16, top + ROW[me.facing] * 32, 16, 32, x, y, 16, 32);
  c.restore();
}

/** An assistant: typing with its back to you, or walking about. */
const mateLayer = (c: Pen, sheet: CanvasImageSource, mate: Mate, frame: Frame, beat: number) => {
  const top = LOOK[mate.look], { x, y, base } = DESK[mate.desk];
  return isTyping(mate)
    ? { base: base! + 1, put: () => c.drawImage(sheet, (3 + (beat % 2)) * 16, top + 32, 16, 32, x + 16, y + 21, 16, 32) }
    : { base: mate.y, put: () => character(c, sheet, mate, frame, top) };
};

/** `sheet` is you and `helpers` the assistants. Either can be null, while it loads or when it could not: then they are left out. */
export function drawFrame(c: Pen, home: CanvasImageSource, sheet: CanvasImageSource | null, helpers: CanvasImageSource | null, frame: Frame) {
  const { zoom, x, y } = frame.camera;
  c.setTransform(1, 0, 0, 1, 0, 0);
  fill(c, GRASS, 0, 0, c.canvas.width, c.canvas.height);
  c.imageSmoothingEnabled = false;
  c.setTransform(zoom, 0, 0, zoom, Math.round(-x * zoom), Math.round(-y * zoom));
  c.drawImage(home, -YARD.x, -YARD.y);
  const { day } = frame;
  lightYard(c, day.light);
  for (const t of LIVE) piece(c, t, { ...STILL, day });
  // From the back of the room to the front, so the character passes behind and in front of furniture.
  const { resting } = frame, beat = frame.calm ? 0 : frame.beat, asleep = resting === "bed" ? sheet : null;
  const mates = helpers ? frame.mates : [];
  const on = [resting && RUNS[resting], ...mates.filter(isTyping).map((m) => DESK[m.desk])];
  const layers = THINGS.filter((t) => t.base !== undefined).map((t) => ({ base: t.base!, put: () => piece(c, t, { asleep, on: on.includes(t), beat, day }) }));
  const pose = resting && POSES[resting]?.(beat);
  if (sheet && pose) layers.push({ base: pose.base, put: () => c.drawImage(sheet, pose.column * 16, pose.row * 32, 16, 32, pose.x - 8, pose.y - 31, 16, 32) });
  else if (sheet && !asleep) layers.push({ base: frame.me.y, put: () => character(c, sheet, frame.me, frame) });
  const { pet } = frame;
  if (pet) layers.push({ base: pet.y - 0.5, put: () => drawPet(c, pet, frame) });
  if (helpers) for (const mate of mates) layers.push(mateLayer(c, helpers, mate, frame, beat));
  for (const { put } of layers.sort((a, b) => a.base - b.base)) put();
  lightRooms(c, day.light, LAMPS.filter((l) => !asleep || l.kind !== "nightstand"));
  if (asleep) night(c, { ...STILL, day, asleep }, frame);
  if (resting === "deck") notes(c, beat);
  if (frame.playing && sheet) note(c, frame);
  if (frame.wholeMap) for (const { id, name, floor } of ROOMS) if (id !== "hall") pill(c, frame, name, (floor[0] + floor[2] / 2) * TILE, (floor[1] + floor[3]) * TILE - 12);
  // Over the thing itself, but under what hangs high on a wall, so you can still see it.
  const use = !frame.resting && USES.find((u) => u.id === frame.near);
  if (use) pill(c, frame, `E  ${capital(doing(use))}`, use.area[0] + use.area[2] / 2, use.area[1] < TILE * 2 ? use.area[1] + use.area[3] + 8 : use.area[1] - 10);
}

/** A label at a point in the home. Drawn at screen size so it stays sharp, and kept inside the canvas. */
function pill(c: Pen, { camera }: Frame, text: string, x: number, y: number) {
  const px = window.devicePixelRatio || 1;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.font = `600 ${14 * px}px ${getComputedStyle(c.canvas).fontFamily}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const w = c.measureText(text).width + 18 * px, h = 26 * px, gap = 6 * px;
  const within = (at: number, half: number, full: number) => Math.max(half + gap, Math.min(full - half - gap, at));
  const cx = within((x - camera.x) * camera.zoom, w / 2, c.canvas.width), cy = within((y - camera.y) * camera.zoom, h / 2, c.canvas.height);
  fill(c, "#14111bd9", cx - w / 2, cy - h / 2, w, h);
  c.fillStyle = "#ffffff";
  c.fillText(text, cx, cy);
}
