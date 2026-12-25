/** Draws the home: puts the pieces, the rooms and the character together. */
import { boards, DOORWAY, fill, INK, LOOKS, PIECES, WOOD, type Pen, type State } from "./art";
import type { Frame } from "./game";
import { DOORS, ROOMS, SIZE, THINGS, TILE, USES, type Thing } from "./map";
import type { Facing } from "./walk";

function piece(c: Pen, { kind, x, y }: Thing, state: State) {
  c.save();
  c.translate(x, y);
  PIECES[kind](c, state);
  c.restore();
}
const STILL: State = { on: false, asleep: null, beat: 0 };

/** Everything that never changes: walls, floors and what lies flat on them. Drawn once, then copied into every frame. */
export function paintHome(): HTMLCanvasElement {
  const home = document.createElement("canvas");
  [home.width, home.height] = [SIZE.w, SIZE.h];
  const c = home.getContext("2d")!;
  fill(c, INK, 0, 0, SIZE.w, SIZE.h);
  fill(c, "#372c48", 1, 1, SIZE.w - 2, SIZE.h - 2);
  for (const { id, floor } of ROOMS) {
    const [x, y, w, h] = floor.map((n) => n * TILE), look = LOOKS[id];
    fill(c, INK, x - 1, y - 33, w + 2, h + 34);
    fill(c, look.wall, x, y - 32, w, 32);
    look.paper(c, x, y - 32, w);
    fill(c, look.cap, x, y - 32, w, 2);
    // The skirting board, and the shadow the wall throws on the floor.
    fill(c, "#f0e6da", x, y - 5, w, 5);
    fill(c, "#fffaf2", x, y - 5, w, 1);
    fill(c, "#b8a99c", x, y - 1, w, 1);
    boards(c, x, y, w, h, look.floor);
    fill(c, "#1a10242e", x, y, w, 4, x, y, 2, h);
  }
  for (const [x, y, w, h] of DOORS.map((d) => d.map((n) => n * TILE))) {
    // Seen from the side: the wall above the opening, a beam, then the floor.
    fill(c, INK, x - 1, y - 28, w + 2, h + 30);
    fill(c, "#54466b", x, y - 27, w, 20);
    fill(c, "#6a5a84", x, y - 27, w, 1);
    fill(c, WOOD.mid, x, y - 6, w, 6);
    fill(c, WOOD.bright, x, y - 6, w, 1);
    fill(c, WOOD.dark, x, y - 1, w, 1);
    boards(c, x - 1, y, w + 2, h, DOORWAY);
    fill(c, "#1a102433", x - 1, y, w + 2, 4);
    fill(c, WOOD.light, x - 1, y + h, w + 2, 1);
  }
  for (const t of THINGS) if (t.base === undefined) piece(c, t, STILL);
  return home;
}

const BED = THINGS.find((t) => t.kind === "bed")!, WINDOW = THINGS.find((t) => t.kind === "window")!;
const PC = THINGS.find((t) => t.kind === "desk" && t.x === USES.find((u) => u.id === "pc")!.solid[0])!;

/** Night in the bedroom, with a Z that rises from the bed. */
function night(c: Pen, state: State, { beat, calm }: Frame) {
  piece(c, WINDOW, state);
  for (const n of calm ? [1] : [beat % 4, (beat + 2) % 4]) {
    const x = BED.x + 27 + n * 2, y = BED.y + 2 - n * 5;
    fill(c, "#ffffff", x, y, 4, 1, x + 2, y + 1, 1, 1, x + 1, y + 2, 1, 1, x, y + 3, 4, 1);
  }
  const [x, y, w, h] = ROOMS[0].floor.map((n) => n * TILE);
  fill(c, "#0b0a2a70", x, y - 32, w, h + 32);
}

/** At the PC, seen from behind: columns four and five of the "up" row are hands on the keyboard. */
function working(c: Pen, sheet: CanvasImageSource, { beat, calm }: Frame) {
  c.drawImage(sheet, (calm ? 3 : 3 + (beat % 2)) * 16, 32, 16, 32, PC.x + 16, PC.y + 21, 16, 32);
}

const ROW: Record<Facing, number> = { down: 0, up: 1, right: 2, left: 2 };
const STEPS = [0, 1, 2, 1];

/** The character sheet has frames of 16 by 32: walking in the first three columns, and one row each for down, up and right. */
function character(c: Pen, sheet: CanvasImageSource, { me, time, calm }: Frame) {
  const x = Math.round(me.x) - 8, y = Math.round(me.y) - 31;
  const column = me.moving && !calm ? STEPS[Math.floor(time * 8) % 4] : 1;
  fill(c, "#00000033", x + 3, y + 29, 10, 3);
  c.save();
  if (me.facing === "left") {
    c.translate(x * 2 + 16, 0);
    c.scale(-1, 1);
  }
  c.drawImage(sheet, column * 16, ROW[me.facing] * 32, 16, 32, x, y, 16, 32);
  c.restore();
}

export function drawFrame(c: Pen, home: CanvasImageSource, sheet: CanvasImageSource, frame: Frame) {
  const { zoom, x, y } = frame.camera;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.imageSmoothingEnabled = false;
  c.setTransform(zoom, 0, 0, zoom, Math.round(-x * zoom), Math.round(-y * zoom));
  c.drawImage(home, 0, 0);
  // From the back of the room to the front, so the character passes behind and in front of furniture.
  const standing = THINGS.filter((t): t is Thing & { base: number } => t.base !== undefined).sort((a, b) => a.base - b.base);
  const asleep = frame.resting === "bed" ? sheet : null;
  const put = (t: Thing) => piece(c, t, { asleep, on: t === PC && frame.resting === "pc", beat: frame.calm ? 0 : frame.beat });
  for (const t of standing) if (t.base <= frame.me.y) put(t);
  if (!frame.resting) character(c, sheet, frame);
  for (const t of standing) if (t.base > frame.me.y) put(t);
  if (asleep) night(c, { ...STILL, asleep }, frame);
  if (frame.resting === "pc") working(c, sheet, frame);
  if (frame.wholeMap) for (const { name, floor } of ROOMS) pill(c, frame, name, (floor[0] + floor[2] / 2) * TILE, (floor[1] + floor[3]) * TILE - 12);
  const use = !frame.resting && USES.find((u) => u.id === frame.near);
  if (use) pill(c, frame, `E  Use the ${use.name}`, use.area[0] + use.area[2] / 2, use.area[1] - 10);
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
