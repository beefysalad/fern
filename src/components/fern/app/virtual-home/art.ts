/** Virtual Home's furniture, floors and walls: Fern's own art, drawn from scratch as boxes of flat color. Only the character comes from an art pack. */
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
};

/** Fills boxes of one color, four numbers each: x, y, width, height. */
export const fill = (c: Pen, color: string, ...boxes: number[]) => {
  c.fillStyle = color;
  for (let i = 0; i < boxes.length; i += 4) c.fillRect(boxes[i], boxes[i + 1], boxes[i + 2], boxes[i + 3]);
};

export const INK = "#241a2c";
export const WOOD = { dark: "#5f3828", mid: "#8c5638", light: "#ad7348", bright: "#cf9862" };
const LEAF = { dark: "#2c6246", mid: "#3f8a58", light: "#6cba72" };
const BRASS = "#f2cf83";
const PLUM = "#573a90";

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
  fill(c, "#f4f0f7", x + 1, y + 1, 5, 5);
  fill(c, "#5a3323", x + 2, y + 1, 3, 2);
}
function pot(c: Pen, x: number, y: number, w: number, [mid, light, dark]: readonly [string, string, string]) {
  fill(c, INK, x, y, w, 4, x + 1, y + 4, w - 2, 7);
  fill(c, mid, x + 1, y + 1, w - 2, 2, x + 2, y + 4, w - 4, 6);
  fill(c, light, x + 1, y + 1, w - 3, 1);
  fill(c, dark, x + w - 4, y + 4, 2, 6, x + 2, y + 9, w - 4, 1);
}
/** Leaves share one outline, so it goes down first. */
function leaves(c: Pen, ...boxes: [x: number, y: number, w: number, h: number][]) {
  for (const [x, y, w, h] of boxes) fill(c, INK, x - 1, y, w + 2, h, x, y - 1, w, h + 2);
  for (const [x, y, w, h] of boxes) {
    fill(c, LEAF.mid, x, y, w, h);
    fill(c, LEAF.light, x, y, 1, Math.ceil(h * 0.6));
    fill(c, LEAF.dark, x + w - 1, y + 1, 1, h - 1);
  }
}
/** Rings of light around a lamp. */
function glow(c: Pen, x: number, y: number, reach: number) {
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

const CORAL = ["#d0684f", "#ec8f70", "#9c4336"] as const;
function armchair(c: Pen, shades: readonly [string, string, string]) {
  shadow(c, 1, 25, 24);
  block(c, 3, 0, 18, 17, shades);
  fill(c, shades[2], 6, 5, 12, 1);
  block(c, 5, 12, 14, 10, [shades[1], shades[1], shades[0]]);
  block(c, 0, 9, 7, 16, shades);
  block(c, 17, 9, 7, 16, shades);
  fill(c, shades[2], 7, 21, 10, 3);
  fill(c, INK, 2, 25, 3, 2, 19, 25, 3, 2);
  block(c, 8, 6, 8, 7, ["#ffd27d", "#ffe9b5", "#d69c41"]);
}
const BOOKS = ["#c8504b", "#e0a13c", "#3f7fb5", "#5aa06a", "#8a62c4", "#e8dfcf", "#d9764a", "#3b5f8c"];
/** Three rows of books. The same number always gives the same books. */
function bookshelf(c: Pen, start: number) {
  shadow(c, 1, 45, 32);
  wood(c, 0, 0, 32, 46);
  fill(c, "#3f241d", 2, 3, 28, 40);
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
    fill(c, "#efe9f4", 1, 11, 30, 33);
    fill(c, "#cfc5dc", 1, 11, 30, 1, 30, 12, 1, 20);
    fill(c, "#b9aecb", 4, 13, 24, 11);
    fill(c, "#ffffff", 5, 13, 22, 9);
    fill(c, "#e3dbec", 5, 20, 22, 2, 25, 14, 2, 7);
    // The head on the pillow, from the last column of the character sheet. The blanket covers the rest.
    if (asleep) c.drawImage(asleep, 128, 0, 16, 20, 8, 5, 16, 20);
    fill(c, "#fdfbff", 1, 24, 30, 4);
    fill(c, "#d5cbe3", 1, 27, 30, 1);
    fill(c, "#7450b4", 1, 28, 30, 16);
    fill(c, "#8d69cd", 1, 28, 30, 1, 1, 28, 1, 15);
    fill(c, PLUM, 29, 29, 2, 15, 1, 42, 30, 2);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      const x = 5 + i * 7 - (row % 2) * 3, y = 31 + row * 4;
      fill(c, "#c9b1ef", x + 1, y, 1, 3, x, y + 1, 3, 1);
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
    const [mid, light, dark] = asleep ? ["#cdbf9c", "#e4d9bd", "#a99a78"] : ["#ffe08a", "#fff6cf", "#eeb552"];
    fill(c, mid, 4, 1, 8, 6);
    fill(c, light, 4, 1, 3, 5);
    fill(c, dark, 10, 2, 2, 5);
    fill(c, "#c39a52", 7, 8, 1, 3);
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
  window(c, { asleep: night }) {
    fill(c, INK, 3, 0, 30, 26);
    fill(c, "#e9dcc3", 4, 1, 28, 24);
    fill(c, night ? "#1d2a58" : "#7dbbe8", 6, 3, 24, 19);
    fill(c, night ? "#2a3c73" : "#a9d8f3", 6, 12, 24, 10);
    if (night) {
      fill(c, "#f7efc6", 22, 5, 5, 5);
      fill(c, "#1d2a58", 21, 4, 4, 4);
      fill(c, "#ffffff", 9, 6, 1, 1, 14, 10, 1, 1, 11, 15, 1, 1, 26, 14, 1, 1);
    } else fill(c, "#ffffff", 9, 6, 7, 2, 11, 5, 3, 1, 21, 10, 7, 2);
    fill(c, night ? "#20433f" : "#5fa468", 6, 18, 24, 4);
    fill(c, night ? "#2b5a50" : "#7fc07f", 6, 18, 9, 1, 19, 17, 8, 1);
    fill(c, "#e9dcc3", 17, 2, 2, 21);
    fill(c, "#c4b292", 31, 1, 1, 24, 4, 23, 28, 2);
    fill(c, INK, 0, 0, 36, 2);
    fill(c, WOOD.bright, 1, 0, 34, 1);
    for (const x of [1, 28]) {
      fill(c, INK, x - 1, 2, 9, 21);
      fill(c, "#e7a4b8", x, 2, 7, 20);
      fill(c, "#f6c6d3", x + 1, 2, 1, 19, x + 4, 2, 1, 19);
      fill(c, "#c27a92", x + 2, 2, 1, 20, x + 6, 2, 1, 20);
    }
  },
  picture(c) {
    wood(c, 0, 0, 18, 15);
    fill(c, "#f3d9a8", 2, 2, 14, 11);
    fill(c, "#ee9f6c", 2, 7, 14, 3);
    fill(c, "#fff0c4", 10, 3, 4, 4);
    fill(c, "#5d7fa8", 2, 9, 14, 4, 5, 7, 4, 2, 6, 6, 2, 1);
  },
  plant(c) {
    shadow(c, 2, 27, 13);
    leaves(c, [7, 1, 3, 16], [2, 6, 3, 8], [12, 5, 3, 9], [4, 3, 3, 12], [10, 3, 2, 12]);
    pot(c, 2, 17, 12, ["#c26d49", "#e29a70", "#8f452f"]);
  },
  palm(c) {
    shadow(c, 3, 47, 19);
    fill(c, INK, 10, 14, 4, 24);
    fill(c, WOOD.light, 11, 14, 2, 24);
    fill(c, WOOD.dark, 11, 18, 2, 1, 11, 23, 2, 1, 11, 28, 2, 1, 11, 33, 2, 1);
    leaves(c, [10, 2, 4, 13], [4, 5, 6, 4], [1, 8, 4, 7], [15, 5, 6, 4], [19, 8, 4, 7], [5, 12, 5, 3], [14, 12, 5, 3], [6, 1, 4, 3], [15, 1, 4, 3]);
    fill(c, LEAF.mid, 5, 5, 14, 4, 4, 9, 17, 3);
    fill(c, LEAF.dark, 8, 8, 9, 1);
    fill(c, LEAF.light, 6, 5, 4, 1);
    pot(c, 5, 37, 14, ["#e8dfd0", "#fbf6ec", "#b3a58f"]);
  },
  desk(c, { on, beat }) {
    shadow(c, 1, 33, 48);
    fill(c, INK, 0, 12, 48, 22);
    fill(c, WOOD.mid, 1, 24, 46, 9);
    fill(c, WOOD.light, 1, 13, 46, 10);
    fill(c, WOOD.bright, 1, 13, 46, 1);
    fill(c, WOOD.dark, 1, 22, 46, 1);
    fill(c, "#1a1220", 14, 25, 20, 9);
    for (const x of [2, 36]) {
      fill(c, WOOD.dark, x, 25, 10, 7);
      fill(c, WOOD.light, x, 25, 10, 1);
      fill(c, INK, x, 28, 10, 1);
      fill(c, BRASS, x + 4, 26, 2, 1, x + 4, 30, 2, 1);
    }
    fill(c, INK, 13, -5, 22, 17, 21, 12, 6, 3, 18, 14, 12, 1);
    fill(c, "#514a63", 14, -4, 20, 15);
    fill(c, on ? "#2d2553" : "#2b2637", 15, -3, 18, 11);
    fill(c, "#6d6582", 22, 12, 4, 2);
    if (on) {
      const shift = beat % 3;
      fill(c, "#9be3b4", 17, -1, 7 + shift * 2, 1, 19, 5, 11 - shift * 2, 1);
      fill(c, "#c3b1f2", 19, 1, 9 - shift, 1);
      fill(c, "#ffd27d", 19, 3, 5 + shift, 1);
    } else fill(c, "#4a4359", 16, -2, 5, 1, 16, -1, 3, 1);
    fill(c, INK, 15, 16, 18, 6);
    fill(c, "#e8e4ee", 16, 17, 16, 4);
    fill(c, "#a9a2ba", 17, 18, 14, 1, 18, 20, 10, 1);
    fill(c, INK, 35, 17, 4, 5);
    fill(c, "#e8e4ee", 36, 18, 2, 3);
    mug(c, 3, 13);
  },
  chair(c) {
    shadow(c, 1, 18, 15);
    fill(c, INK, 2, 13, 12, 5, 7, 12, 2, 5);
    fill(c, "#6d6582", 3, 16, 2, 1, 11, 16, 2, 1, 7, 14, 2, 3);
    block(c, 1, 0, 14, 13, ["#6c5ab0", "#9583d8", "#4a3c84"]);
    fill(c, "#8472c6", 4, 3, 8, 6);
    fill(c, "#5b4a9c", 4, 8, 8, 1);
  },
  whiteboard(c) {
    fill(c, INK, 0, 0, 54, 28);
    fill(c, "#b7b0c4", 1, 1, 52, 26);
    fill(c, "#fbfafd", 3, 3, 48, 20);
    fill(c, "#dcd6e6", 3, 22, 48, 1);
    fill(c, "#7a2fc2", 6, 5, 14, 2);
    fill(c, "#a9a2ba", 6, 9, 18, 1, 6, 12, 14, 1, 6, 15, 16, 1);
    for (const [color, x, y] of [["#ffd27d", 29, 5], ["#8fd0ae", 39, 5], ["#f3a0a0", 29, 14], ["#9cc4ee", 39, 14]] as const) {
      fill(c, color, x, y, 8, 7);
      fill(c, "#00000030", x + 1, y + 2, 6, 1, x + 1, y + 4, 4, 1, x, y + 6, 8, 1);
    }
    fill(c, "#d9544d", 8, 24, 6, 2);
    fill(c, "#3f7fb5", 16, 24, 6, 2);
    fill(c, INK, 42, 24, 7, 2);
  },
  clock(c) {
    fill(c, INK, 3, 0, 8, 14, 1, 1, 12, 12, 0, 3, 14, 8);
    fill(c, BRASS, 3, 1, 8, 12, 1, 3, 12, 8);
    fill(c, "#fffaf0", 3, 3, 8, 8, 4, 2, 6, 10, 2, 4, 10, 6);
    fill(c, INK, 7, 3, 1, 5, 7, 7, 3, 1);
    fill(c, "#d9544d", 7, 7, 1, 1);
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
    fill(c, "#3f7fb5", 20, 7, 11, 6);
    fill(c, "#ffffff", 20, 13, 11, 1);
    fill(c, "#ffd27d", 22, 9, 5, 1);
  },
  landscape(c) {
    wood(c, 0, 0, 34, 21);
    fill(c, "#a8d3ea", 2, 2, 30, 17);
    fill(c, "#ffffff", 5, 4, 7, 2, 20, 6, 8, 2);
    fill(c, "#7f94b5", 9, 9, 14, 6, 12, 7, 8, 2);
    fill(c, "#f4f7fb", 14, 5, 4, 2);
    fill(c, "#5a9b63", 2, 13, 30, 6);
    fill(c, "#7cbc74", 2, 13, 12, 1, 22, 14, 10, 1);
    fill(c, "#4f8fc0", 14, 15, 8, 4, 12, 17, 12, 2);
  },
  cactus(c) {
    shadow(c, 2, 25, 12);
    leaves(c, [5, 2, 5, 15], [1, 6, 3, 5], [11, 4, 3, 6]);
    fill(c, LEAF.mid, 3, 9, 3, 2, 9, 8, 3, 2);
    fill(c, "#e9f2c8", 6, 5, 1, 1, 8, 8, 1, 1, 6, 11, 1, 1, 2, 8, 1, 1, 12, 6, 1, 1);
    fill(c, "#f08fae", 6, 0, 3, 2);
    pot(c, 2, 15, 11, ["#4f8fb5", "#7fb6d6", "#336586"]);
  },
  poster(c) {
    fill(c, INK, 0, 0, 18, 24);
    fill(c, "#2b1f4e", 1, 1, 16, 22);
    fill(c, "#ff7fa5", 4, 5, 10, 10, 3, 7, 12, 6);
    fill(c, "#ffd27d", 6, 7, 6, 6);
    fill(c, "#2b1f4e", 3, 10, 12, 1, 3, 13, 12, 1);
    fill(c, "#ffffff", 4, 18, 10, 1, 6, 20, 6, 1);
  },
  speaker(c) {
    shadow(c, 1, 31, 20);
    block(c, 0, 0, 20, 32, ["#3a3448", "#5d556f", "#262031"]);
    fill(c, INK, 6, 3, 8, 8, 5, 4, 10, 6);
    fill(c, "#7b7390", 7, 4, 6, 6);
    fill(c, INK, 9, 6, 2, 2, 4, 15, 12, 12, 3, 17, 14, 8);
    fill(c, "#7b7390", 5, 16, 10, 10);
    fill(c, "#4d465e", 6, 17, 8, 8);
    fill(c, BRASS, 8, 19, 4, 4);
    fill(c, "#6d6582", 16, 29, 2, 1);
  },
  deck(c, { on, beat }) {
    shadow(c, 1, 31, 58);
    fill(c, INK, 2, 18, 6, 14, 50, 18, 6, 14);
    fill(c, WOOD.mid, 3, 18, 4, 13, 51, 18, 4, 13);
    wood(c, 0, 4, 58, 16);
    fill(c, INK, 3, 2, 22, 13, 33, 2, 22, 13, 26, 4, 6, 10);
    fill(c, "#514a63", 4, 3, 20, 11, 34, 3, 20, 11, 27, 5, 4, 8);
    for (const [x, label] of [[5, "#ee6f92"], [35, "#ffd27d"]] as const) {
      fill(c, INK, x + 3, 4, 8, 9, x + 2, 5, 10, 7, x + 1, 6, 12, 5);
      fill(c, "#6d6582", x + 3, 6, 8, 1);
      fill(c, label, x + 5, 7, 4, 3);
      // A glint that goes round with the record.
      const [gx, gy] = [[3, 5], [9, 6], [10, 10], [4, 11]][on ? beat % 4 : 0];
      fill(c, "#ffffff90", x + gx, gy, 2, 1);
      fill(c, "#d5cfe0", x + 14, 4, 1, 6, x + 13, 9, 1, 2);
    }
    ["#6cf0a0", "#ffd27d", "#ff8d7a"].forEach((color, i) => {
      const loud = on ? (beat * 3 + i * 5) % 5 : 0;
      fill(c, on ? color : "#7b7390", 28 + i, 11 - loud, 1, 1 + loud);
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
    fill(c, "#e39a45", 4, 17, 8, 17, 3, 18, 10, 4, 2, 26, 12, 7);
    fill(c, "#f8c57a", 3, 18, 1, 4, 2, 26, 1, 6, 4, 17, 6, 1);
    fill(c, "#b06a2b", 11, 18, 2, 4, 12, 27, 2, 6, 4, 33, 8, 1);
    fill(c, INK, 6, 21, 4, 4, 5, 29, 6, 2);
    fill(c, "#fff8e8", 7, 14, 1, 15);
    fill(c, INK, 2, 36, 4, 2, 10, 36, 4, 2);
  },
  tv(c, { on, beat }) {
    shadow(c, 3, 40, 52);
    wood(c, 0, 28, 56, 12);
    fill(c, WOOD.dark, 3, 31, 16, 6, 22, 31, 12, 6, 37, 31, 16, 6);
    fill(c, WOOD.light, 4, 32, 15, 5, 38, 32, 15, 5);
    fill(c, INK, 24, 33, 8, 3);
    fill(c, LEAF.light, 25, 34, 1, 1);
    fill(c, BRASS, 10, 34, 3, 1, 44, 34, 3, 1);
    fill(c, INK, 3, 0, 50, 27, 22, 27, 12, 2);
    fill(c, on ? "#4fa3d8" : "#2b2637", 5, 2, 46, 22);
    fill(c, "#514a63", 5, 25, 46, 1);
    if (!on) return fill(c, "#443d55", 7, 4, 12, 1, 7, 6, 7, 1, 7, 8, 3, 1);
    // Someone crossing a field.
    fill(c, "#8fd4ff24", 0, -2, 56, 2, 1, 0, 2, 27, 53, 0, 2, 27);
    fill(c, "#8fd0f0", 5, 2, 46, 8);
    fill(c, "#fff3bf", 39, 4, 7, 7);
    fill(c, "#ffffff", 9 + (beat % 6), 5, 10, 2, 11 + (beat % 6), 4, 5, 1);
    fill(c, LEAF.mid, 5, 17, 46, 7);
    fill(c, LEAF.light, 5, 17, 46, 1);
    const x = 10 + ((beat * 2) % 28);
    fill(c, INK, x, 11, 6, 9);
    fill(c, "#e8633f", x + 1, 12, 4, 5);
    fill(c, "#ffe0c2", x + 1, 12, 4, 2);
    fill(c, "#3b3f78", x + 1, 17, 4, 2);
  },
  sofa(c) {
    shadow(c, 1, 27, 54);
    block(c, 0, 4, 9, 23, CORAL);
    block(c, 45, 4, 9, 23, CORAL);
    block(c, 6, 0, 42, 26, CORAL);
    fill(c, CORAL[2], 27, 3, 1, 20);
    fill(c, CORAL[1], 8, 3, 38, 1);
    fill(c, "#b65440", 8, 17, 38, 6);
    fill(c, INK, 3, 27, 3, 2, 48, 27, 3, 2);
  },
  coralChair: (c) => armchair(c, CORAL),
  tealChair: (c) => armchair(c, ["#4b8f86", "#74b9ad", "#2f645f"]),
  violetChair: (c) => armchair(c, ["#7a5bc0", "#a184e0", "#523a8c"]),
  lamp(c) {
    glow(c, 8, 6, 26);
    shadow(c, 3, 43, 11);
    fill(c, INK, 2, 0, 12, 10, 7, 10, 2, 31, 3, 40, 10, 4);
    fill(c, "#ffe08a", 3, 1, 10, 8);
    fill(c, "#fff6cf", 3, 1, 3, 7);
    fill(c, "#eeb552", 11, 2, 2, 7);
    fill(c, "#c39a52", 4, 41, 8, 2, 7, 10, 1, 30);
  },
  shelf: (c) => bookshelf(c, 3),
  otherShelf: (c) => bookshelf(c, 11),
  lastShelf: (c) => bookshelf(c, 20),
  mirror(c) {
    fill(c, INK, 0, 0, 40, 26);
    fill(c, "#d5cfe0", 1, 1, 38, 24);
    fill(c, "#a5cfe0", 3, 3, 34, 20);
    fill(c, "#c8e6f0", 8, 3, 5, 20, 16, 3, 2, 20);
    fill(c, "#86b3c8", 3, 21, 34, 2);
  },
  treadmill(c) {
    shadow(c, 0, 48, 33);
    block(c, 0, 8, 32, 41, ["#4a4359", "#6d6582", "#2f2a3b"]);
    fill(c, INK, 5, 11, 22, 36);
    fill(c, "#5f5774", 6, 12, 20, 34);
    for (let y = 14; y < 46; y += 6) fill(c, "#79708f", 6, y, 20, 1);
    fill(c, "#ee8a4a", 2, 12, 2, 34, 28, 12, 2, 34);
    fill(c, INK, 1, 0, 4, 20, 27, 0, 4, 20, 3, 0, 26, 10);
    fill(c, "#b7b0c4", 2, 1, 2, 18, 28, 1, 2, 18);
    fill(c, "#3a3448", 5, 1, 22, 8);
    fill(c, "#26202f", 9, 2, 14, 5);
    fill(c, "#4a4359", 11, 4, 10, 1);
    fill(c, "#ff6b5e", 24, 4, 2, 2);
  },
  weights(c) {
    shadow(c, 1, 28, 50);
    fill(c, INK, 0, 8, 50, 20);
    fill(c, "#514a63", 1, 9, 48, 5, 1, 19, 48, 5);
    fill(c, "#7b7390", 1, 9, 48, 1, 1, 19, 48, 1);
    fill(c, "#2f2a3b", 1, 14, 48, 4, 1, 24, 48, 3);
    ["#d9544d", "#e6a23c", "#3f7fb5", "#5aa06a"].forEach((color, i) => {
      for (const [y, plate] of [[4, color], [14, "#8d86a0"]] as const) {
        const x = 3 + i * 12;
        fill(c, INK, x - 1, y, 4, 8, x + 5, y, 4, 8, x + 3, y + 2, 2, 4);
        fill(c, plate, x, y + 1, 2, 6, x + 6, y + 1, 2, 6);
        fill(c, "#ffffff55", x, y + 1, 1, 5, x + 6, y + 1, 1, 5);
        fill(c, "#d5cfe0", x + 3, y + 3, 2, 2);
      }
    });
  },
  mat(c) {
    fill(c, INK, 0, 1, 46, 18);
    fill(c, "#3f9c97", 1, 2, 44, 16);
    fill(c, "#66c2bb", 1, 2, 44, 1, 1, 2, 1, 16);
    fill(c, "#2c7470", 2, 17, 43, 1);
    fill(c, "#7fd0c9", 8, 6, 30, 1, 8, 13, 30, 1);
    block(c, 40, 0, 7, 20, ["#3f9c97", "#8adbd3", "#2c7470"]);
    fill(c, "#2c7470", 42, 3, 2, 14);
  },
  ball(c) {
    shadow(c, 3, 16, 13);
    fill(c, INK, 5, 0, 8, 18, 2, 2, 14, 14, 1, 4, 16, 10, 0, 6, 18, 6);
    fill(c, "#e8707f", 5, 1, 8, 16, 3, 3, 12, 12, 2, 5, 14, 8, 1, 7, 16, 4);
    fill(c, "#f9aab2", 5, 2, 5, 2, 3, 4, 3, 4);
    fill(c, "#b94a5b", 12, 13, 3, 2, 8, 15, 5, 1, 14, 9, 2, 3);
    fill(c, "#c95868", 2, 9, 14, 1);
  },
  coats(c) {
    shadow(c, 3, 41, 12);
    fill(c, INK, 7, 0, 4, 40, 1, 3, 16, 3, 3, 39, 12, 3);
    fill(c, WOOD.light, 8, 1, 2, 38, 2, 4, 14, 1, 4, 40, 10, 1);
    block(c, 0, 6, 8, 19, CORAL);
    block(c, 10, 6, 8, 15, ["#3f7fb5", "#74abd8", "#2c5a84"]);
  },
  rug: (c) => rug(c, 76, 46, ["#5d4a9a", "#735fb4", "#c3b1f2"]),
  blueRug: (c) => rug(c, 80, 42, ["#34507a", "#456796", "#9cc4ee"]),
  pinkRug: (c) => rug(c, 88, 50, ["#7d2f5e", "#96437a", "#f0a5cc"]),
  loungeRug: (c) => rug(c, 84, 58, ["#2f5688", "#41709f", "#9cc4ee"]),
  redRug: (c) => rug(c, 92, 52, ["#7a3b32", "#944d40", "#f0c08a"]),
  runner: (c) => rug(c, 292, 18, ["#8a4b52", "#a56067", "#f0c9a0"]),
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
export const DOORWAY = boards(40, ["#a4764f", "#8c6140", "#b58860"]);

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
  bedroom: { floor: boards(44, ["#a884a0", "#946f8d", "#b793af"]), wall: "#6d62ad", cap: "#8f84cf", paper: stars("#8378c4") },
  office: { floor: boards(52, ["#bd895c", "#a5734a", "#cc9a6c"]), wall: "#3d5a7e", cap: "#5c7fa8", paper: panels("#4d6d94") },
  music: {
    // Carpet: loose threads in two shades.
    floor(c, x, y, w, h) {
      fill(c, "#8d5a86", x, y, w, h);
      for (let row = 0; row < h; row += 4) for (let at = (row % 8) / 2; at < w; at += 4) {
        fill(c, (at * 3 + row * 5) % 7 < 3 ? "#a06c98" : "#7a4a74", x + at, y + row + 1, 1, 1);
      }
    },
    wall: "#7b3f6c", cap: "#a35f92", paper: stripes("#87497a"),
  },
  lounge: { floor: boards(60, ["#c79868", "#b08152", "#d6aa7b"]), wall: "#3f7a80", cap: "#64a3a6", paper: stripes("#478489") },
  library: {
    // Parquet: four strips a square, turned every other one.
    floor: squares((c, x, y, odd) => {
      fill(c, "#a8703f", x, y, 16, 16);
      for (let i = 0; i < 16; i += 4) {
        if (odd) {
          fill(c, "#8f5b32", x + i + 3, y, 1, 16);
          fill(c, "#b98050", x + i, y, 1, 16);
        } else {
          fill(c, "#8f5b32", x, y + i + 3, 16, 1);
          fill(c, "#b98050", x, y + i, 16, 1);
        }
      }
    }),
    wall: "#4f6e4c", cap: "#769a6c", paper: panels("#618260"),
  },
  gym: {
    floor: squares((c, x, y) => {
      fill(c, "#6f7f8c", x, y, 16, 16);
      fill(c, "#5f6e7b", x + 15, y, 1, 16, x, y + 15, 16, 1);
      fill(c, "#8797a3", x + 4, y + 5, 1, 1, x + 11, y + 10, 1, 1);
    }),
    wall: "#a35a45", cap: "#c77f64", paper: bricks("#8d4a39"),
  },
  hall: { floor: squares((c, x, y, odd) => fill(c, odd ? "#c9b8a1" : "#d9cbb8", x, y, 16, 16)), wall: "#8b6f9c", cap: "#b094bf", paper: panels("#9c80ad") },
};
