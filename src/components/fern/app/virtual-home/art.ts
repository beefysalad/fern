/** Virtual Home's furniture, floors and walls: Fern's own art, drawn from scratch as boxes of flat color. Only the character comes from an art pack. */
import type { Day, Plants } from "./day";
import type { RoomId, ThingKind } from "./map";

export type Pen = CanvasRenderingContext2D;
/** What a piece can show besides its usual look. */
export type State = {
  /** In use: a PC, a TV or a music deck that is on. */
  on: boolean;
  /** Set while the character sleeps: the sheet to draw it from. */
  asleep: CanvasImageSource | null;
  /** Counts up slowly while something is in use. */
  beat: number;
  /** What the home shows about your day. */
  day: Day;
};

/** Fills boxes of one color, four numbers each: x, y, width, height. */
export const fill = (c: Pen, color: string, ...boxes: number[]) => {
  c.fillStyle = color;
  for (let i = 0; i < boxes.length; i += 4) c.fillRect(boxes[i], boxes[i + 1], boxes[i + 2], boxes[i + 3]);
};

export const INK = "#574d68";
export const WOOD = { dark: "#8f6446", mid: "#bd8a61", light: "#d5a87c", bright: "#efcda4" };
/** Leaves by how the plants are doing. */
const LEAVES: Record<Plants, { dark: string; mid: string; light: string }> = {
  dry: { dark: "#8f7d50", mid: "#b8a567", light: "#d6c58f" },
  usual: { dark: "#4c7a62", mid: "#5c9c71", light: "#82c487" },
  bloom: { dark: "#418060", mid: "#54ac6c", light: "#86d684" },
};
const BRASS = "#f4d696";
const PLUM = "#7058a1";

/** An outlined block with its corners cut. The light comes from the top left. */
function block(c: Pen, x: number, y: number, w: number, h: number, [mid, light, dark]: readonly [string, string, string]) {
  fill(c, INK, x + 1, y, w - 2, h, x, y + 1, w, h - 2);
  fill(c, mid, x + 1, y + 1, w - 2, h - 2);
  fill(c, dark, x + 1, y + h - 2, w - 2, 1, x + w - 2, y + 1, 1, h - 2);
  fill(c, light, x + 1, y + 1, w - 3, 1, x + 1, y + 1, 1, h - 3);
}
const wood = (c: Pen, x: number, y: number, w: number, h: number) => block(c, x, y, w, h, [WOOD.mid, WOOD.bright, WOOD.dark]);
const shadow = (c: Pen, x: number, y: number, w: number) => fill(c, "#1a102433", x, y, w, 3);

function mug(c: Pen, x: number, y: number) {
  fill(c, INK, x, y, 7, 7, x + 7, y + 2, 2, 3);
  fill(c, "#f6f2f8", x + 1, y + 1, 5, 5);
  fill(c, "#735244", x + 2, y + 1, 3, 2);
}
function pot(c: Pen, x: number, y: number, w: number, [mid, light, dark]: readonly [string, string, string]) {
  fill(c, INK, x, y, w, 4, x + 1, y + 4, w - 2, 7);
  fill(c, mid, x + 1, y + 1, w - 2, 2, x + 2, y + 4, w - 4, 6);
  fill(c, light, x + 1, y + 1, w - 3, 1);
  fill(c, dark, x + w - 4, y + 4, 2, 6, x + 2, y + 9, w - 4, 1);
}
/** Leaves share one outline, so it goes down first. */
function leaves(c: Pen, leaf: (typeof LEAVES)[Plants], ...boxes: [x: number, y: number, w: number, h: number][]) {
  for (const [x, y, w, h] of boxes) fill(c, INK, x - 1, y, w + 2, h, x, y - 1, w, h + 2);
  for (const [x, y, w, h] of boxes) {
    fill(c, leaf.mid, x, y, w, h);
    fill(c, leaf.light, x, y, 1, Math.ceil(h * 0.6));
    fill(c, leaf.dark, x + w - 1, y + 1, 1, h - 1);
  }
}
/** A dry leaf on the floor, or small flowers. */
function mood(c: Pen, plants: Plants, [x, y]: readonly [number, number], ...flowers: [x: number, y: number][]) {
  if (plants === "dry") fill(c, LEAVES.dry.mid, x, y, 3, 1);
  if (plants === "bloom") for (const [fx, fy] of flowers) {
    fill(c, "#ffb3cf", fx, fy, 3, 3);
    fill(c, "#fff2a8", fx + 1, fy + 1, 1, 1);
  }
}
/** Rings of light around a lamp. */
export function glow(c: Pen, x: number, y: number, reach: number) {
  for (const r of [reach, Math.floor(reach * 0.68), Math.floor(reach * 0.4)]) {
    for (let row = -r; row <= r; row += 2) {
      const half = Math.floor(Math.sqrt(r * r - row * row) / 2) * 2;
      fill(c, "#ffe9a01c", x - half, y + row, half * 2, 2);
    }
  }
}
function rug(c: Pen, w: number, h: number, [edge, middle, thread]: readonly [string, string, string]) {
  for (let y = 2; y < h - 1; y += 3) fill(c, thread, -2, y, 2, 1, w, y, 2, 1);
  fill(c, edge, 0, 0, w, h);
  fill(c, thread, 3, 3, w - 6, 1, 3, h - 4, w - 6, 1, 3, 3, 1, h - 6, w - 4, 3, 1, h - 6);
  fill(c, middle, 6, 6, w - 12, h - 12);
  for (let y = 10, row = 0; y < h - 11; y += 8, row++) for (let x = 11 + (row % 2) * 6; x < w - 12; x += 12) fill(c, thread, x + 1, y, 1, 3, x, y + 1, 3, 1);
}

const CORAL = ["#d77f69", "#efa085", "#ab5f54"] as const;
function armchair(c: Pen, shades: readonly [string, string, string]) {
  shadow(c, 1, 25, 24);
  block(c, 3, 0, 18, 17, shades);
  fill(c, shades[2], 6, 5, 12, 1);
  block(c, 5, 12, 14, 10, [shades[1], shades[1], shades[0]]);
  block(c, 0, 9, 7, 16, shades);
  block(c, 17, 9, 7, 16, shades);
  fill(c, shades[2], 7, 21, 10, 3);
  fill(c, INK, 2, 25, 3, 2, 19, 25, 3, 2);
  block(c, 8, 6, 8, 7, ["#ffd990", "#ffecc0", "#dcab5e"]);
}
const CUPS = [[8, 6, "#f2b63c", "#ffe08a"], [1, 9, "#b9c3d3", "#eef3fa"], [15, 9, "#d08a56", "#f0b88a"]] as const;
const BOOKS = ["#d06a66", "#e5af59", "#5c92c0", "#73ae80", "#9c7acd", "#ebe4d6", "#df8b65", "#58779d"];
/** Three rows of books. The same number always gives the same books. */
function bookshelf(c: Pen, start: number) {
  shadow(c, 1, 45, 32);
  wood(c, 0, 0, 32, 46);
  fill(c, "#5c453f", 2, 3, 28, 40);
  let n = start;
  for (let row = 0; row < 3; row++) {
    const y = 3 + row * 14;
    for (let x = 3; x < 27; ) {
      n = (n * 7 + 5) % 31;
      const w = 2 + (n % 2), h = 8 + (n % 4);
      if (n % 9 === 4 && x < 22) {
        // One lying flat.
        fill(c, BOOKS[(n + 3) % 8], x, y + 9, 8, 3);
        fill(c, "#ffffff40", x, y + 9, 8, 1);
        x += 9;
        continue;
      }
      fill(c, BOOKS[n % 8], x, y + 12 - h, w, h);
      fill(c, "#ffffff45", x, y + 12 - h, 1, h);
      fill(c, "#0000003a", x, y + 14 - h, w, 1);
      x += w + (n % 5 === 0 ? 2 : 0);
    }
    fill(c, INK, 2, y + 12, 28, 1);
    fill(c, WOOD.bright, 2, y + 13, 28, 1);
  }
  fill(c, INK, 2, 46, 4, 1, 26, 46, 4, 1);
}

/** Every piece, from its own top left. */
export const PIECES: Record<ThingKind, (c: Pen, state: State) => void> = {
  bed(c, { asleep }) {
    shadow(c, 1, 47, 32);
    wood(c, 0, 0, 32, 12);
    fill(c, WOOD.dark, 4, 4, 11, 5, 17, 4, 11, 5);
    fill(c, WOOD.light, 5, 4, 10, 1, 18, 4, 10, 1);
    fill(c, INK, 0, 10, 32, 35);
    fill(c, "#f1ecf6", 1, 11, 30, 33);
    fill(c, "#d6cee1", 1, 11, 30, 1, 30, 12, 1, 20);
    fill(c, "#c4bad3", 4, 13, 24, 11);
    fill(c, "#ffffff", 5, 13, 22, 9);
    fill(c, "#e7e0ef", 5, 20, 22, 2, 25, 14, 2, 7);
    // The head on the pillow, from the last column of the character sheet. The blanket covers the rest.
    if (asleep) c.drawImage(asleep, 128, 0, 16, 20, 8, 5, 16, 20);
    fill(c, "#fdfcff", 1, 24, 30, 4);
    fill(c, "#dbd3e7", 1, 27, 30, 1);
    fill(c, "#896abf", 1, 28, 30, 16);
    fill(c, "#9e80d4", 1, 28, 30, 1, 1, 28, 1, 15);
    fill(c, PLUM, 29, 29, 2, 15, 1, 42, 30, 2);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      const x = 5 + i * 7 - (row % 2) * 3, y = 31 + row * 4;
      fill(c, "#d1bdf1", x + 1, y, 1, 3, x, y + 1, 3, 1);
    }
    wood(c, 0, 41, 32, 8);
    fill(c, WOOD.light, 3, 43, 26, 2);
  },
  nightstand(c, { asleep }) {
    if (!asleep) glow(c, 8, 5, 22);
    shadow(c, 1, 23, 15);
    wood(c, 0, 10, 16, 14);
    fill(c, WOOD.light, 1, 11, 14, 3);
    fill(c, INK, 2, 15, 12, 1);
    fill(c, WOOD.light, 3, 17, 10, 4);
    fill(c, BRASS, 7, 18, 2, 1);
    fill(c, INK, 3, 0, 10, 8, 7, 8, 2, 4, 5, 11, 6, 1);
    const [mid, light, dark] = asleep ? ["#d4c9ab", "#e8dfc7", "#b6a98c"] : ["#ffe59c", "#fff7d6", "#f1c06c"];
    fill(c, mid, 4, 1, 8, 6);
    fill(c, light, 4, 1, 3, 5);
    fill(c, dark, 10, 2, 2, 5);
    fill(c, "#cca96c", 7, 8, 1, 3);
  },
  wardrobe(c) {
    shadow(c, 1, 40, 32);
    wood(c, 0, 0, 32, 40);
    fill(c, WOOD.light, 1, 1, 30, 4);
    fill(c, WOOD.bright, 1, 1, 30, 1);
    fill(c, INK, 1, 5, 30, 1, 16, 6, 1, 33);
    for (const x of [3, 18]) {
      fill(c, WOOD.dark, x, 8, 11, 12, x, 23, 11, 12);
      fill(c, WOOD.light, x + 1, 9, 10, 11, x + 1, 24, 10, 11);
      fill(c, WOOD.mid, x + 2, 10, 8, 9, x + 2, 25, 8, 9);
    }
    fill(c, BRASS, 13, 20, 2, 4, 18, 20, 2, 4);
    fill(c, INK, 2, 40, 4, 2, 26, 40, 4, 2);
  },
  window(c, { asleep, day: { light } }) {
    const night = asleep || light === "night";
    fill(c, INK, 3, 0, 30, 26);
    fill(c, "#ece1cc", 4, 1, 28, 24);
    fill(c, night ? "#3f4a71" : "#90c5eb", 6, 3, 24, 19);
    fill(c, night ? "#4a5988" : "#b6def5", 6, 12, 24, 10);
    if (night) {
      fill(c, "#f8f1cf", 22, 5, 5, 5);
      fill(c, "#3f4a71", 21, 4, 4, 4);
      fill(c, "#ffffff", 9, 6, 1, 1, 14, 10, 1, 1, 11, 15, 1, 1, 26, 14, 1, 1);
    } else fill(c, "#ffffff", 9, 6, 7, 2, 11, 5, 3, 1, 21, 10, 7, 2);
    fill(c, night ? "#415f5c" : "#77b27f", 6, 18, 24, 4);
    fill(c, night ? "#4b736a" : "#92c992", 6, 18, 9, 1, 19, 17, 8, 1);
    if (!night && light !== "day") {
      const [top, low, sun] = light === "morning" ? ["#ffd3a8", "#ffeccb", "#fff6d8"] : ["#e8788a", "#ffb27a", "#ffe08a"];
      fill(c, top, 6, 3, 24, 9);
      fill(c, low, 6, 12, 24, 6);
      fill(c, sun, 20, light === "morning" ? 9 : 12, 6, 5);
    }
    fill(c, "#ece1cc", 17, 2, 2, 21);
    fill(c, "#cdbea2", 31, 1, 1, 24, 4, 23, 28, 2);
    fill(c, INK, 0, 0, 36, 2);
    fill(c, WOOD.bright, 1, 0, 34, 1);
    for (const x of [1, 28]) {
      fill(c, INK, x - 1, 2, 9, 21);
      fill(c, "#ebb2c3", x, 2, 7, 20);
      fill(c, "#f7cfda", x + 1, 2, 1, 19, x + 4, 2, 1, 19);
      fill(c, "#cb8ea2", x + 2, 2, 1, 20, x + 6, 2, 1, 20);
    }
  },
  picture(c) {
    wood(c, 0, 0, 18, 15);
    fill(c, "#f5dfb5", 2, 2, 14, 11);
    fill(c, "#f1ad82", 2, 7, 14, 3);
    fill(c, "#fff2cd", 10, 3, 4, 4);
    fill(c, "#7592b5", 2, 9, 14, 4, 5, 7, 4, 2, 6, 6, 2, 1);
  },
  plant(c, { day: { plants } }) {
    shadow(c, 2, 27, 13);
    leaves(c, LEAVES[plants], [7, 1, 3, 16], [2, 6, 3, 8], [12, 5, 3, 9], [4, 3, 3, 12], [10, 3, 2, 12]);
    pot(c, 2, 17, 12, ["#cb8364", "#e6a985", "#a0614e"]);
    mood(c, plants, [14, 26], [7, 0], [2, 5], [12, 4]);
  },
  palm(c, { day: { plants } }) {
    const LEAF = LEAVES[plants];
    shadow(c, 3, 47, 19);
    fill(c, INK, 10, 14, 4, 24);
    fill(c, WOOD.light, 11, 14, 2, 24);
    fill(c, WOOD.dark, 11, 18, 2, 1, 11, 23, 2, 1, 11, 28, 2, 1, 11, 33, 2, 1);
    leaves(c, LEAF, [10, 2, 4, 13], [4, 5, 6, 4], [1, 8, 4, 7], [15, 5, 6, 4], [19, 8, 4, 7], [5, 12, 5, 3], [14, 12, 5, 3], [6, 1, 4, 3], [15, 1, 4, 3]);
    fill(c, LEAF.mid, 5, 5, 14, 4, 4, 9, 17, 3);
    fill(c, LEAF.dark, 8, 8, 9, 1);
    fill(c, LEAF.light, 6, 5, 4, 1);
    pot(c, 5, 37, 14, ["#ebe4d7", "#fcf7ef", "#beb2a0"]);
    mood(c, plants, [21, 46], [4, 3], [18, 4], [11, 9]);
  },
  desk(c, { on, beat }) {
    shadow(c, 1, 33, 48);
    fill(c, INK, 0, 12, 48, 22);
    fill(c, WOOD.mid, 1, 24, 46, 9);
    fill(c, WOOD.light, 1, 13, 46, 10);
    fill(c, WOOD.bright, 1, 13, 46, 1);
    fill(c, WOOD.dark, 1, 22, 46, 1);
    fill(c, "#3c3641", 14, 25, 20, 9);
    for (const x of [2, 36]) {
      fill(c, WOOD.dark, x, 25, 10, 7);
      fill(c, WOOD.light, x, 25, 10, 1);
      fill(c, INK, x, 28, 10, 1);
      fill(c, BRASS, x + 4, 26, 2, 1, x + 4, 30, 2, 1);
    }
    fill(c, INK, 13, -5, 22, 17, 21, 12, 6, 3, 18, 14, 12, 1);
    fill(c, "#6b657a", 14, -4, 20, 15);
    fill(c, on ? "#4c466d" : "#4b4755", 15, -3, 18, 11);
    fill(c, "#837c95", 22, 12, 4, 2);
    if (on) {
      const shift = beat % 3;
      fill(c, "#aae7bf", 17, -1, 7 + shift * 2, 1, 19, 5, 11 - shift * 2, 1);
      fill(c, "#ccbdf4", 19, 1, 9 - shift, 1);
      fill(c, "#ffd990", 19, 3, 5 + shift, 1);
    } else fill(c, "#655f72", 16, -2, 5, 1, 16, -1, 3, 1);
    fill(c, INK, 15, 16, 18, 6);
    fill(c, "#ebe8f1", 16, 17, 16, 4);
    fill(c, "#b6b0c4", 17, 18, 14, 1, 18, 20, 10, 1);
    fill(c, INK, 35, 17, 4, 5);
    fill(c, "#ebe8f1", 36, 18, 2, 3);
    mug(c, 3, 13);
  },
  chair(c) {
    shadow(c, 1, 18, 15);
    fill(c, INK, 2, 13, 12, 5, 7, 12, 2, 5);
    fill(c, "#837c95", 3, 16, 2, 1, 11, 16, 2, 1, 7, 14, 2, 3);
    block(c, 1, 0, 14, 13, ["#8273bc", "#a596de", "#655996"]);
    fill(c, "#9687cf", 4, 3, 8, 6);
    fill(c, "#7465ab", 4, 8, 8, 1);
  },
  whiteboard(c, { day: { board, ticket } }) {
    fill(c, INK, 0, 0, 54, 28);
    fill(c, "#c2bccd", 1, 1, 52, 26);
    fill(c, "#fcfbfd", 3, 3, 48, 20);
    fill(c, "#e1dcea", 3, 22, 48, 1);
    // One line for each task, never what it says.
    board?.slice(0, 3).forEach((done, i) => {
      const y = 5 + i * 6;
      fill(c, done ? "#5bb478" : "#8b84a0", 5, y, 4, 4);
      if (!done) fill(c, "#ffffff", 6, y + 1, 2, 2);
      fill(c, done ? "#d3cedd" : "#5f5876", 11, y + 1, [18, 14, 16][i], 2);
    });
    if (board && ticket) {
      fill(c, "#a877d8", 34, 4, 15, 17);
      fill(c, "#ffffff", 36, 7, 11, 1, 36, 10, 8, 1, 36, 13, 10, 1);
      fill(c, "#ffe08a", 36, 17, 6, 2);
    }
    if (!board) {
      fill(c, "#8e4ecb", 6, 5, 14, 2);
      fill(c, "#b6b0c4", 6, 9, 18, 1, 6, 12, 14, 1, 6, 15, 16, 1);
    }
    if (!board) for (const [color, x, y] of [["#ffd990", 29, 5], ["#a0d7ba", 39, 5], ["#f5aeae", 29, 14], ["#abcdf1", 39, 14]] as const) {
      fill(c, color, x, y, 8, 7);
      fill(c, "#00000030", x + 1, y + 2, 6, 1, x + 1, y + 4, 4, 1, x, y + 6, 8, 1);
    }
    fill(c, "#df6e68", 8, 24, 6, 2);
    fill(c, "#5c92c0", 16, 24, 6, 2);
    fill(c, INK, 42, 24, 7, 2);
  },
  clock(c) {
    fill(c, INK, 3, 0, 8, 14, 1, 1, 12, 12, 0, 3, 14, 8);
    fill(c, BRASS, 3, 1, 8, 12, 1, 3, 12, 8);
    fill(c, "#fffbf2", 3, 3, 8, 8, 4, 2, 6, 10, 2, 4, 10, 6);
    fill(c, INK, 7, 3, 1, 5, 7, 7, 3, 1);
    fill(c, "#df6e68", 7, 7, 1, 1);
  },
  table(c) {
    shadow(c, 2, 22, 34);
    fill(c, INK, 3, 14, 5, 10, 28, 14, 5, 10);
    fill(c, WOOD.mid, 4, 14, 3, 9, 29, 14, 3, 9);
    wood(c, 0, 3, 36, 15);
    fill(c, WOOD.light, 2, 5, 31, 10);
    fill(c, WOOD.bright, 2, 5, 31, 1, 6, 9, 9, 1, 20, 12, 8, 1);
    mug(c, 5, 5);
    fill(c, INK, 19, 6, 13, 9);
    fill(c, "#5c92c0", 20, 7, 11, 6);
    fill(c, "#ffffff", 20, 13, 11, 1);
    fill(c, "#ffd990", 22, 9, 5, 1);
  },
  /** A narrow table for keys, flowers and letters. */
  console(c, { day: { mail } }) {
    shadow(c, 1, 23, 34);
    fill(c, INK, 2, 10, 4, 14, 30, 10, 4, 14);
    fill(c, WOOD.mid, 3, 10, 2, 13, 31, 10, 2, 13);
    wood(c, 0, 5, 36, 9);
    fill(c, WOOD.light, 2, 7, 32, 3);
    fill(c, INK, 25, -3, 7, 10);
    fill(c, "#8fb8d8", 26, -2, 5, 8);
    fill(c, "#6cba72", 26, -8, 1, 6, 28, -10, 1, 8, 30, -7, 1, 5);
    fill(c, "#ffb3cf", 25, -10, 3, 3, 28, -12, 3, 3, 30, -9, 3, 3);
    if (!mail) return;
    fill(c, INK, 5, 1, 15, 10);
    fill(c, "#fffdf6", 6, 2, 13, 8);
    fill(c, "#d8cfc0", 6, 2, 2, 1, 8, 3, 2, 1, 10, 4, 5, 1, 15, 3, 2, 1, 17, 2, 2, 1);
    fill(c, "#e0524f", 14, 6, 4, 3);
  },
  landscape(c) {
    wood(c, 0, 0, 34, 21);
    fill(c, "#b5daed", 2, 2, 30, 17);
    fill(c, "#ffffff", 5, 4, 7, 2, 20, 6, 8, 2);
    fill(c, "#92a4c0", 9, 9, 14, 6, 12, 7, 8, 2);
    fill(c, "#f6f8fc", 14, 5, 4, 2);
    fill(c, "#73aa7a", 2, 13, 30, 6);
    fill(c, "#90c689", 2, 13, 12, 1, 22, 14, 10, 1);
    fill(c, "#69a0c9", 14, 15, 8, 4, 12, 17, 12, 2);
  },
  cactus(c, { day: { plants } }) {
    const LEAF = LEAVES[plants];
    shadow(c, 2, 25, 12);
    leaves(c, LEAF, [5, 2, 5, 15], [1, 6, 3, 5], [11, 4, 3, 6]);
    fill(c, LEAF.mid, 3, 9, 3, 2, 9, 8, 3, 2);
    fill(c, "#ecf4d0", 6, 5, 1, 1, 8, 8, 1, 1, 6, 11, 1, 1, 2, 8, 1, 1, 12, 6, 1, 1);
    fill(c, "#f2a0ba", 6, 0, 3, 2);
    pot(c, 2, 15, 11, ["#69a0c0", "#92c1dc", "#527c98"]);
    mood(c, plants, [13, 24], [1, 4], [11, 2]);
  },
  poster(c) {
    fill(c, INK, 0, 0, 18, 24);
    fill(c, "#4b4169", 1, 1, 16, 22);
    fill(c, "#ff92b2", 4, 5, 10, 10, 3, 7, 12, 6);
    fill(c, "#ffd990", 6, 7, 6, 6);
    fill(c, "#4b4169", 3, 10, 12, 1, 3, 13, 12, 1);
    fill(c, "#ffffff", 4, 18, 10, 1, 6, 20, 6, 1);
  },
  speaker(c) {
    shadow(c, 1, 31, 20);
    block(c, 0, 0, 20, 32, ["#585263", "#756e85", "#474150"]);
    fill(c, INK, 6, 3, 8, 8, 5, 4, 10, 6);
    fill(c, "#8f88a1", 7, 4, 6, 6);
    fill(c, INK, 9, 6, 2, 2, 4, 15, 12, 12, 3, 17, 14, 8);
    fill(c, "#8f88a1", 5, 16, 10, 10);
    fill(c, "#686276", 6, 17, 8, 8);
    fill(c, BRASS, 8, 19, 4, 4);
    fill(c, "#837c95", 16, 29, 2, 1);
  },
  deck(c, { on, beat }) {
    shadow(c, 1, 31, 58);
    fill(c, INK, 2, 18, 6, 14, 50, 18, 6, 14);
    fill(c, WOOD.mid, 3, 18, 4, 13, 51, 18, 4, 13);
    wood(c, 0, 4, 58, 16);
    fill(c, INK, 3, 2, 22, 13, 33, 2, 22, 13, 26, 4, 6, 10);
    fill(c, "#6b657a", 4, 3, 20, 11, 34, 3, 20, 11, 27, 5, 4, 8);
    for (const [x, label] of [[5, "#f185a2"], [35, "#ffd990"]] as const) {
      fill(c, INK, x + 3, 4, 8, 9, x + 2, 5, 10, 7, x + 1, 6, 12, 5);
      fill(c, "#837c95", x + 3, 6, 8, 1);
      fill(c, label, x + 5, 7, 4, 3);
      // A glint that goes round with the record.
      const [gx, gy] = [[3, 5], [9, 6], [10, 10], [4, 11]][on ? beat % 4 : 0];
      fill(c, "#ffffff90", x + gx, gy, 2, 1);
      fill(c, "#dbd6e5", x + 14, 4, 1, 6, x + 13, 9, 1, 2);
    }
    ["#82f2ae", "#ffd990", "#ff9e8e"].forEach((color, i) => {
      const loud = on ? (beat * 3 + i * 5) % 5 : 0;
      fill(c, on ? color : "#8f88a1", 28 + i, 11 - loud, 1, 1 + loud);
    });
    // A crate of records under it.
    fill(c, INK, 14, 20, 30, 10);
    fill(c, WOOD.light, 15, 21, 28, 8);
    for (let i = 0; i < 13; i++) fill(c, BOOKS[(i * 3) % 8], 16 + i * 2, 22, 1, 6);
  },
  guitar(c) {
    shadow(c, 1, 37, 14);
    fill(c, INK, 6, 0, 4, 18, 5, 1, 6, 4);
    fill(c, WOOD.dark, 7, 1, 2, 17);
    fill(c, BRASS, 5, 2, 1, 1, 10, 2, 1, 1, 5, 4, 1, 1, 10, 4, 1, 1);
    fill(c, INK, 3, 16, 10, 19, 2, 18, 12, 5, 1, 25, 14, 9);
    fill(c, "#e7a961", 4, 17, 8, 17, 3, 18, 10, 4, 2, 26, 12, 7);
    fill(c, "#f9ce8e", 3, 18, 1, 4, 2, 26, 1, 6, 4, 17, 6, 1);
    fill(c, "#bc804b", 11, 18, 2, 4, 12, 27, 2, 6, 4, 33, 8, 1);
    fill(c, INK, 6, 21, 4, 4, 5, 29, 6, 2);
    fill(c, "#fff9eb", 7, 14, 1, 15);
    fill(c, INK, 2, 36, 4, 2, 10, 36, 4, 2);
  },
  tv(c, { on, beat }) {
    shadow(c, 3, 40, 52);
    wood(c, 0, 28, 56, 12);
    fill(c, WOOD.dark, 3, 31, 16, 6, 22, 31, 12, 6, 37, 31, 16, 6);
    fill(c, WOOD.light, 4, 32, 15, 5, 38, 32, 15, 5);
    fill(c, INK, 24, 33, 8, 3);
    fill(c, LEAVES.usual.light, 25, 34, 1, 1);
    fill(c, BRASS, 10, 34, 3, 1, 44, 34, 3, 1);
    fill(c, INK, 3, 0, 50, 27, 22, 27, 12, 2);
    fill(c, on ? "#69b1de" : "#4b4755", 5, 2, 46, 22);
    fill(c, "#6b657a", 5, 25, 46, 1);
    if (!on) return fill(c, "#605a6e", 7, 4, 12, 1, 7, 6, 7, 1, 7, 8, 3, 1);
    // Someone crossing a field.
    fill(c, "#8fd4ff24", 0, -2, 56, 2, 1, 0, 2, 27, 53, 0, 2, 27);
    fill(c, "#a0d7f2", 5, 2, 46, 8);
    fill(c, "#fff5c9", 39, 4, 7, 7);
    fill(c, "#ffffff", 9 + (beat % 6), 5, 10, 2, 11 + (beat % 6), 4, 5, 1);
    fill(c, LEAVES.usual.mid, 5, 17, 46, 7);
    fill(c, LEAVES.usual.light, 5, 17, 46, 1);
    const x = 10 + ((beat * 2) % 28);
    fill(c, INK, x, 11, 6, 9);
    fill(c, "#eb7a5c", x + 1, 12, 4, 5);
    fill(c, "#ffe5cb", x + 1, 12, 4, 2);
    fill(c, "#585c8c", x + 1, 17, 4, 2);
  },
  sofa(c) {
    shadow(c, 1, 27, 54);
    block(c, 0, 4, 9, 23, CORAL);
    block(c, 45, 4, 9, 23, CORAL);
    block(c, 6, 0, 42, 26, CORAL);
    fill(c, CORAL[2], 27, 3, 1, 20);
    fill(c, CORAL[1], 8, 3, 38, 1);
    fill(c, "#c16e5d", 8, 17, 38, 6);
    fill(c, INK, 3, 27, 3, 2, 48, 27, 3, 2);
  },
  coralChair: (c) => armchair(c, CORAL),
  tealChair: (c) => armchair(c, ["#66a098", "#89c4b9", "#4e7b77"]),
  violetChair: (c) => armchair(c, ["#8e74c9", "#af96e5", "#6c589d"]),
  lamp(c) {
    glow(c, 8, 6, 26);
    shadow(c, 3, 43, 11);
    fill(c, INK, 2, 0, 12, 10, 7, 10, 2, 31, 3, 40, 10, 4);
    fill(c, "#ffe59c", 3, 1, 10, 8);
    fill(c, "#fff7d6", 3, 1, 3, 7);
    fill(c, "#f1c06c", 11, 2, 2, 7);
    fill(c, "#cca96c", 4, 41, 8, 2, 7, 10, 1, 30);
  },
  shelf: (c) => bookshelf(c, 3),
  otherShelf: (c) => bookshelf(c, 11),
  /** Your finished shelf fills from the bottom, one book for each thing you finished. It holds 27. */
  lastShelf(c, { day: { books } }) {
    if (books === null) return bookshelf(c, 20);
    shadow(c, 1, 45, 32);
    wood(c, 0, 0, 32, 46);
    fill(c, "#7a5a4c", 2, 3, 28, 40);
    for (const y of [15, 29, 43]) {
      fill(c, INK, 2, y, 28, 1);
      if (y < 43) fill(c, WOOD.bright, 2, y + 1, 28, 1);
    }
    for (let i = 0; i < Math.min(27, books); i++) {
      const floor = 43 - Math.floor(i / 9) * 14, x = 3 + (i % 9) * 3, h = 8 + ((i * 5) % 4);
      fill(c, BOOKS[(i * 3) % 8], x, floor - h, 3, h);
      fill(c, "#ffffff55", x, floor - h, 1, h);
      fill(c, "#ffe08a", x + 1, floor + 2 - h, 1, 2);
    }
    fill(c, INK, 2, 46, 4, 1, 26, 46, 4, 1);
  },
  /** Room for three cups: gold in the middle for the longest streak, then silver and bronze. */
  cups(c, { day: { cups } }) {
    fill(c, INK, 0, 17, 22, 4);
    fill(c, WOOD.bright, 1, 18, 20, 1);
    fill(c, WOOD.mid, 1, 19, 20, 1);
    CUPS.slice(0, cups).forEach(([x, y, mid, light]) => {
      fill(c, INK, x - 1, y - 1, 8, 6, x + 1, y + 5, 4, 2, x, 15, 6, 2);
      fill(c, mid, x, y, 6, 4, x + 1, y + 4, 4, 1, x + 2, y + 5, 2, 10 - y, x + 1, 15, 4, 2);
      fill(c, light, x, y, 2, 4);
    });
  },
  /** The newest two finished epics: a house and flowers. */
  epics(c, { day: { epics } }) {
    for (let i = 0; i < Math.min(2, epics); i++) {
      const x = i * 25;
      fill(c, INK, x, 0, 22, 18);
      fill(c, "#f2b63c", x + 1, 1, 20, 16);
      fill(c, "#ffe08a", x + 1, 1, 20, 1, x + 1, 1, 1, 16);
      if (i) {
        fill(c, "#ffe3ee", x + 3, 3, 16, 12);
        fill(c, "#6cba72", x + 7, 11, 1, 4, x + 13, 11, 1, 4);
        fill(c, "#e8708f", x + 5, 6, 5, 5, x + 11, 5, 5, 6);
        fill(c, "#ffe08a", x + 7, 8, 1, 1, x + 13, 7, 1, 2);
      } else {
        fill(c, "#bfe6f5", x + 3, 3, 16, 12);
        fill(c, "#8fd08a", x + 3, 11, 16, 4);
        fill(c, "#8c5bc0", x + 7, 6, 8, 1, x + 6, 7, 10, 1);
        fill(c, "#fff6e8", x + 7, 8, 8, 5);
        fill(c, "#8c5bc0", x + 10, 10, 2, 3);
      }
    }
  },
  mirror(c) {
    fill(c, INK, 0, 0, 40, 26);
    fill(c, "#dbd6e5", 1, 1, 38, 24);
    fill(c, "#b2d6e5", 3, 3, 34, 20);
    fill(c, "#d0eaf2", 8, 3, 5, 20, 16, 3, 2, 20);
    fill(c, "#98bed0", 3, 21, 34, 2);
  },
  treadmill(c) {
    shadow(c, 0, 48, 33);
    block(c, 0, 8, 32, 41, ["#655f72", "#837c95", "#4e4a58"]);
    fill(c, INK, 5, 11, 22, 36);
    fill(c, "#777089", 6, 12, 20, 34);
    for (let y = 14; y < 46; y += 6) fill(c, "#8d85a0", 6, y, 20, 1);
    fill(c, "#f19c65", 2, 12, 2, 34, 28, 12, 2, 34);
    fill(c, INK, 1, 0, 4, 20, 27, 0, 4, 20, 3, 0, 26, 10);
    fill(c, "#c2bccd", 2, 1, 2, 18, 28, 1, 2, 18);
    fill(c, "#585263", 5, 1, 22, 8);
    fill(c, "#47414e", 9, 2, 14, 5);
    fill(c, "#655f72", 11, 4, 10, 1);
    fill(c, "#ff8176", 24, 4, 2, 2);
  },
  weights(c) {
    shadow(c, 1, 28, 50);
    fill(c, INK, 0, 8, 50, 20);
    fill(c, "#6b657a", 1, 9, 48, 5, 1, 19, 48, 5);
    fill(c, "#8f88a1", 1, 9, 48, 1, 1, 19, 48, 1);
    fill(c, "#4e4a58", 1, 14, 48, 4, 1, 24, 48, 3);
    ["#df6e68", "#eab059", "#5c92c0", "#73ae80"].forEach((color, i) => {
      for (const [y, plate] of [[4, color], [14, "#9e98ae"]] as const) {
        const x = 3 + i * 12;
        fill(c, INK, x - 1, y, 4, 8, x + 5, y, 4, 8, x + 3, y + 2, 2, 4);
        fill(c, plate, x, y + 1, 2, 6, x + 6, y + 1, 2, 6);
        fill(c, "#ffffff55", x, y + 1, 1, 5, x + 6, y + 1, 1, 5);
        fill(c, "#dbd6e5", x + 3, y + 3, 2, 2);
      }
    });
  },
  mat(c) {
    fill(c, INK, 0, 1, 46, 18);
    fill(c, "#5caba7", 1, 2, 44, 16);
    fill(c, "#7dcbc5", 1, 2, 44, 1, 1, 2, 1, 16);
    fill(c, "#4c8985", 2, 17, 43, 1);
    fill(c, "#92d7d1", 8, 6, 30, 1, 8, 13, 30, 1);
    block(c, 40, 0, 7, 20, ["#5caba7", "#9ce0da", "#4c8985"]);
    fill(c, "#4c8985", 42, 3, 2, 14);
  },
  ball(c) {
    shadow(c, 3, 16, 13);
    fill(c, INK, 5, 0, 8, 18, 2, 2, 14, 14, 1, 4, 16, 10, 0, 6, 18, 6);
    fill(c, "#eb8592", 5, 1, 8, 16, 3, 3, 12, 12, 2, 5, 14, 8, 1, 7, 16, 4);
    fill(c, "#fab7be", 5, 2, 5, 2, 3, 4, 3, 4);
    fill(c, "#c46574", 12, 13, 3, 2, 8, 15, 5, 1, 14, 9, 2, 3);
    fill(c, "#d1717f", 2, 9, 14, 1);
  },
  coats(c) {
    shadow(c, 3, 41, 12);
    fill(c, INK, 7, 0, 4, 40, 1, 3, 16, 3, 3, 39, 12, 3);
    fill(c, WOOD.light, 8, 1, 2, 38, 2, 4, 14, 1, 4, 40, 10, 1);
    block(c, 0, 6, 8, 19, CORAL);
    block(c, 10, 6, 8, 15, ["#5c92c0", "#89b8de", "#4c7396"]);
  },
  rug: (c) => rug(c, 76, 46, ["#7565a9", "#8877bf", "#ccbdf4"]),
  blueRug: (c) => rug(c, 80, 42, ["#526a8e", "#617ea6", "#abcdf1"]),
  pinkRug: (c) => rug(c, 88, 50, ["#904e76", "#a65f8e", "#f2b2d4"]),
  loungeRug: (c) => rug(c, 84, 58, ["#4e6f9a", "#5e85ad", "#abcdf1"]),
  redRug: (c) => rug(c, 92, 52, ["#8e5851", "#a4685d", "#f2c99c"]),
  runner: (c) => rug(c, 292, 18, ["#9c666c", "#b2787e", "#f2d1ae"]),
};

type Shades = readonly [mid: string, dark: string, light: string];
type Floor = (c: Pen, x: number, y: number, w: number, h: number) => void;
/** Floorboards, eight pixels wide each. */
const boards = (long: number, [mid, dark, light]: Shades): Floor => (c, x, y, w, h) => {
  fill(c, mid, x, y, w, h);
  for (let row = 0; row * 8 < h; row++) {
    const top = y + row * 8;
    fill(c, dark, x, top + 7, w, 1);
    fill(c, light, x, top, w, 1);
    for (let at = Math.floor(row * long * 0.4) % long; at < w; at += long) {
      fill(c, dark, x + at, top, 1, 8);
      const grain = at + Math.floor(long * 0.3), wide = Math.floor(long * 0.25);
      if (grain + wide < w) fill(c, dark, x + grain, top + 4, wide, 1);
    }
  }
};
/** Floors laid in squares of one tile, each drawn by its place. */
const squares = (draw: (c: Pen, x: number, y: number, odd: boolean) => void): Floor => (c, x, y, w, h) => {
  for (let row = 0; row * 16 < h; row++) for (let i = 0; i * 16 < w; i++) draw(c, x + i * 16, y + row * 16, (i + row) % 2 === 1);
};
export const DOORWAY = boards(40, ["#ecd9bf", "#e0c9aa", "#f5e7d2"]);

/** Wallpaper, from the wall's top left. A wall is two tiles high. */
type Paper = (c: Pen, x: number, y: number, w: number) => void;
const stripes = (color: string): Paper => (c, x, y, w) => {
  for (let at = 0; at < w; at += 8) fill(c, color, x + at, y, 4, 32);
};
const panels = (color: string): Paper => (c, x, y, w) => {
  fill(c, color, x, y + 15, w, 1);
  for (let at = 4; at < w - 10; at += 16) fill(c, color, x + at, y + 18, 10, 1, x + at, y + 18, 1, 7, x + at + 9, y + 18, 1, 7);
};
const stars = (color: string): Paper => (c, x, y, w) => {
  for (let row = 0; row < 4; row++) for (let at = 3 + (row % 2) * 4; at < w - 1; at += 8) {
    fill(c, color, x + at, y + 4 + row * 6, 1, 3, x + at - 1, y + 5 + row * 6, 3, 1);
  }
};
const bricks = (color: string): Paper => (c, x, y, w) => {
  for (let row = 0; row < 7; row++) {
    fill(c, color, x, y + 3 + row * 4, w, 1);
    for (let at = (row % 2) * 5; at < w; at += 10) fill(c, color, x + at, y + row * 4, 1, 3);
  }
};

/** Each room's own floor and wall. */
export const LOOKS: Record<RoomId, { floor: Floor; wall: string; cap: string; paper: Paper }> = {
  bedroom: { floor: boards(44, ["#e8dfee", "#dccfe4", "#f1eaf5"]), wall: "#a99cd8", cap: "#d2c9f0", paper: stars("#bbb0e4") },
  office: { floor: boards(52, ["#f0dfc8", "#e6d1b6", "#f7ebd9"]), wall: "#86a3c8", cap: "#b9cde6", paper: panels("#99b3d3") },
  music: {
    // Carpet: loose threads in two shades.
    floor(c, x, y, w, h) {
      fill(c, "#e2c3da", x, y, w, h);
      for (let row = 0; row < h; row += 4) for (let at = (row % 8) / 2; at < w; at += 4) {
        fill(c, (at * 3 + row * 5) % 7 < 3 ? "#ebd3e5" : "#d6b1cc", x + at, y + row + 1, 1, 1);
      }
    },
    wall: "#bd87ae", cap: "#dfb6d4", paper: stripes("#c793b9"),
  },
  lounge: { floor: boards(60, ["#f2e2cb", "#e8d5b9", "#f9eedc"]), wall: "#82b8b8", cap: "#b5dad8", paper: stripes("#8fc2c1") },
  library: {
    // Parquet: four strips a square, turned every other one.
    floor: squares((c, x, y, odd) => {
      fill(c, "#e8cda8", x, y, 16, 16);
      for (let i = 3; i < 16; i += 4) if (odd) fill(c, "#dcbd94", x + i, y, 1, 16); else fill(c, "#dcbd94", x, y + i, 16, 1);
    }),
    wall: "#93b38b", cap: "#c0d8b8", paper: panels("#a3c09b"),
  },
  gym: {
    floor: squares((c, x, y) => {
      fill(c, "#d5dee5", x, y, 16, 16);
      fill(c, "#c6d1da", x + 15, y, 1, 16, x, y + 15, 16, 1);
    }),
    wall: "#d59f88", cap: "#eec5b3", paper: bricks("#c98f78"),
  },
  hall: { floor: squares((c, x, y, odd) => fill(c, odd ? "#ebe2d6" : "#f3ece2", x, y, 16, 16)), wall: "#b9a6ca", cap: "#dccfe7", paper: panels("#c7b6d6") },
};
