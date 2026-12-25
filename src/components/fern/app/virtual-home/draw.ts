/** Draws the home. Every shape here is Fern's own; only the character comes from an art pack (see public/art/virtual-home). */
import type { Frame } from "./game";
import { DOORS, ROOMS, SIZE, THINGS, TILE, USES, type Thing, type ThingKind } from "./map";
import type { Facing } from "./walk";

type Pen = CanvasRenderingContext2D;
/** Fills boxes of one color, four numbers each: x, y, width, height. */
const fill = (c: Pen, color: string, ...boxes: number[]) => {
  c.fillStyle = color;
  for (let i = 0; i < boxes.length; i += 4) c.fillRect(boxes[i], boxes[i + 1], boxes[i + 2], boxes[i + 3]);
};

const EDGE = "#2b2438";
const WOOD = { dark: "#5a3420", mid: "#8a5434", light: "#a96f43" };

const SHAPES: Record<ThingKind, (c: Pen, x: number, y: number) => void> = {
  bed(c, x, y) {
    fill(c, WOOD.dark, x, y, 32, 48);
    fill(c, WOOD.mid, x + 1, y + 1, 30, 7);
    fill(c, "#f3efe6", x + 2, y + 8, 28, 36);
    fill(c, "#ffffff", x + 5, y + 10, 22, 10);
    fill(c, "#dcd6ea", x + 5, y + 19, 22, 1);
    fill(c, "#6f4fb0", x + 2, y + 23, 28, 21);
    fill(c, "#8a6acb", x + 2, y + 23, 28, 3);
    fill(c, "#5b3f95", x + 12, y + 30, 2, 2, x + 20, y + 34, 2, 2, x + 7, y + 36, 2, 2);
    fill(c, WOOD.dark, x, y + 44, 32, 4);
  },
  nightstand(c, x, y) {
    fill(c, "#f5d98b", x + 4, y, 8, 6);
    fill(c, "#c9a24e", x + 7, y + 6, 2, 4);
    fill(c, WOOD.dark, x, y + 10, 16, 12);
    fill(c, WOOD.light, x + 1, y + 10, 14, 3);
    fill(c, WOOD.mid, x + 2, y + 15, 12, 5);
    fill(c, "#e6c48f", x + 7, y + 17, 2, 1);
  },
  wardrobe(c, x, y) {
    fill(c, WOOD.dark, x, y, 32, 40);
    fill(c, WOOD.light, x + 1, y + 1, 30, 4);
    fill(c, WOOD.mid, x + 2, y + 7, 13, 29, x + 17, y + 7, 13, 29);
    fill(c, "#e6c48f", x + 12, y + 21, 2, 4, x + 18, y + 21, 2, 4);
  },
  window(c, x, y) {
    fill(c, "#d9c9a8", x, y, 32, 22);
    fill(c, "#8fc4ea", x + 2, y + 2, 28, 18);
    fill(c, "#c5e2f5", x + 5, y + 5, 8, 2, x + 19, y + 9, 8, 2);
    fill(c, "#74b27c", x + 2, y + 16, 28, 4);
    fill(c, "#d9c9a8", x + 15, y + 2, 2, 18);
  },
  picture(c, x, y) {
    fill(c, WOOD.dark, x, y, 18, 14);
    fill(c, "#f0e4cf", x + 1, y + 1, 16, 12);
    fill(c, "#d98a6a", x + 3, y + 7, 7, 6);
    fill(c, "#7a9bc4", x + 9, y + 4, 6, 9);
  },
  plant(c, x, y) {
    fill(c, "#3f8a55", x + 6, y, 4, 20, x + 2, y + 5, 4, 10, x + 10, y + 4, 4, 11);
    fill(c, "#5cab70", x + 7, y + 2, 2, 12, x + 3, y + 7, 2, 5, x + 11, y + 6, 2, 6);
    fill(c, "#9a4f33", x + 3, y + 17, 10, 11);
    fill(c, "#bd6a47", x + 2, y + 16, 12, 3);
  },
  desk(c, x, y) {
    fill(c, WOOD.dark, x, y + 13, 48, 21);
    fill(c, WOOD.light, x + 1, y + 13, 46, 11);
    fill(c, WOOD.mid, x + 2, y + 26, 10, 7, x + 36, y + 26, 10, 7);
    fill(c, EDGE, x + 13, y + 24, 22, 10);
    // The computer: a dark screen, a stand, a keyboard.
    fill(c, "#23202b", x + 14, y - 2, 20, 15);
    fill(c, "#3a3548", x + 15, y - 1, 18, 12);
    fill(c, "#5d5672", x + 17, y + 1, 7, 1, x + 17, y + 4, 11, 1);
    fill(c, "#23202b", x + 22, y + 13, 4, 3);
    fill(c, "#e4e0ec", x + 16, y + 18, 16, 4);
    fill(c, "#b9b3c8", x + 17, y + 20, 14, 1);
  },
  chair(c, x, y) {
    fill(c, "#00000026", x + 1, y + 12, 14, 3);
    fill(c, EDGE, x + 2, y + 2, 12, 11);
    fill(c, "#6a5a96", x + 3, y + 3, 10, 7);
    fill(c, "#8272b3", x + 3, y + 3, 10, 2);
  },
  whiteboard(c, x, y) {
    fill(c, "#8c8799", x, y, 52, 24);
    fill(c, "#f7f6fa", x + 2, y + 2, 48, 20);
    fill(c, "#7a2fc2", x + 5, y + 5, 14, 2);
    fill(c, "#a9a5b8", x + 5, y + 10, 18, 1, x + 5, y + 13, 14, 1, x + 5, y + 16, 16, 1);
    fill(c, "#f2c879", x + 28, y + 5, 8, 7);
    fill(c, "#7fc4a0", x + 39, y + 5, 8, 7);
    fill(c, "#e59a9a", x + 28, y + 14, 8, 6);
  },
  table(c, x, y) {
    fill(c, WOOD.dark, x, y + 4, 36, 20);
    fill(c, WOOD.light, x + 1, y + 4, 34, 13);
    fill(c, "#ffffff", x + 7, y + 5, 6, 6);
    fill(c, "#6b412a", x + 8, y + 6, 4, 2);
    fill(c, "#7a9bc4", x + 20, y + 7, 10, 7);
    fill(c, "#f0e4cf", x + 21, y + 13, 8, 1);
  },
  rug(c, x, y) {
    fill(c, "#5d4a9a", x, y, 72, 44);
    fill(c, "#b9a6ee", x + 3, y + 3, 66, 1, x + 3, y + 40, 66, 1, x + 3, y + 3, 1, 38, x + 68, y + 3, 1, 38);
    fill(c, "#6d59ad", x + 8, y + 8, 56, 28);
  },
};

/** Everything that never changes: walls, floors and what lies flat on them. Drawn once, then copied into every frame. */
export function paintHome(): HTMLCanvasElement {
  const home = document.createElement("canvas");
  [home.width, home.height] = [SIZE.w, SIZE.h];
  const c = home.getContext("2d")!;
  fill(c, EDGE, 0, 0, SIZE.w, SIZE.h);
  fill(c, "#3a3149", 1, 1, SIZE.w - 2, SIZE.h - 2);
  const boards = ([x, y, w, h]: readonly number[], floor: string, seam: string) => {
    fill(c, floor, x, y, w, h);
    for (let row = 0; row * 8 < h; row++) {
      fill(c, seam, x, y + row * 8 + 7, w, 1);
      for (let bx = (row % 2) * 24 + 16; bx < w; bx += 48) fill(c, seam, x + bx, y + row * 8, 1, 7);
    }
  };
  for (const { floor, colors } of ROOMS) {
    const [x, y, w, h] = floor.map((n) => n * TILE);
    fill(c, colors.wall, x, y - 32, w, 32);
    fill(c, "#ffffff1f", x, y - 32, w, 2);
    fill(c, "#ffffff2e", x, y - 5, w, 1);
    fill(c, "#0000003d", x, y - 4, w, 4);
    boards([x, y, w, h], colors.floor, colors.seam);
    fill(c, "#00000029", x, y, w, 3);
  }
  for (const [x, y, w, h] of DOORS.map((d) => d.map((n) => n * TILE))) {
    fill(c, "#544a68", x, y - 26, w, 26);
    fill(c, "#0000003d", x, y - 4, w, 4);
    boards([x, y, w, h], "#a98c74", "#967b65");
    fill(c, "#00000029", x, y, w, 3);
    fill(c, WOOD.dark, x, y, 1, h, x + w - 1, y, 1, h);
  }
  for (const t of THINGS) if (t.base === undefined) SHAPES[t.kind](c, t.x, t.y);
  return home;
}

const ROW: Record<Facing, number> = { down: 0, up: 1, right: 2, left: 2 };
const STEPS = [0, 1, 2, 1];

const BED = THINGS.find((t) => t.kind === "bed")!, DESK = THINGS.find((t) => t.kind === "desk")!;

/** Asleep under the blanket, from the last column of the sheet, with a Z that rises. */
function asleep(c: Pen, sheet: CanvasImageSource, { beat, calm }: Frame) {
  c.drawImage(sheet, 128, 0, 16, 20, BED.x + 8, BED.y + 3, 16, 20);
  for (const n of calm ? [1] : [beat % 4, (beat + 2) % 4]) {
    const x = BED.x + 27 + n * 2, y = BED.y + 2 - n * 5;
    fill(c, "#ffffff", x, y, 4, 1, x + 2, y + 1, 1, 1, x + 1, y + 2, 1, 1, x, y + 3, 4, 1);
  }
}

/** At the PC, seen from behind: columns four and five of the "up" row are hands on the keyboard. */
function working(c: Pen, sheet: CanvasImageSource, { beat, calm }: Frame) {
  const shift = calm ? 0 : beat % 3;
  fill(c, "#2d2553", DESK.x + 15, DESK.y - 1, 18, 12);
  fill(c, "#9be3b4", DESK.x + 17, DESK.y + 1, 7 + shift * 2, 1, DESK.x + 17, DESK.y + 6, 12 - shift * 3, 1);
  fill(c, "#b9a6ee", DESK.x + 19, DESK.y + 3, 10 - shift, 1, DESK.x + 19, DESK.y + 8, 5 + shift * 2, 1);
  c.drawImage(sheet, (calm ? 3 : 3 + (beat % 2)) * 16, 32, 16, 32, DESK.x + 16, DESK.y + 21, 16, 32);
}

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
  for (const t of standing) if (t.base <= frame.me.y) SHAPES[t.kind](c, t.x, t.y);
  if (!frame.resting) character(c, sheet, frame);
  for (const t of standing) if (t.base > frame.me.y) SHAPES[t.kind](c, t.x, t.y);
  if (frame.resting === "bed") {
    asleep(c, sheet, frame);
    const [rx, ry, rw, rh] = ROOMS[0].floor.map((n) => n * TILE);
    fill(c, "#0b0a2a80", rx, ry - 32, rw, rh + 32);
  }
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
