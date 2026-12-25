/** Virtual Home's furniture, floors and walls: Fern's own art, drawn from scratch as boxes of flat color. Only the character comes from an art pack. */
import type { RoomId, ThingKind } from "./map";

export type Pen = CanvasRenderingContext2D;
/** What a piece can show besides its usual look. */
export type State = {
  /** In use: a PC that is on. */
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
  rug: (c) => rug(c, 76, 46, ["#5d4a9a", "#735fb4", "#c3b1f2"]),
  blueRug: (c) => rug(c, 80, 42, ["#34507a", "#456796", "#9cc4ee"]),
};

type Boards = { long: number; colors: readonly [mid: string, dark: string, light: string] };
/** Floorboards, eight pixels wide each. */
export function boards(c: Pen, x: number, y: number, w: number, h: number, { long, colors: [mid, dark, light] }: Boards) {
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
}
export const DOORWAY: Boards = { long: 40, colors: ["#a4764f", "#8c6140", "#b58860"] };

/** Each room's own floor and wallpaper. The paper is drawn from the wall's top left, two tiles high. */
export const LOOKS: Record<RoomId, { floor: Boards; wall: string; cap: string; paper: (c: Pen, x: number, y: number, w: number) => void }> = {
  bedroom: {
    floor: { long: 44, colors: ["#a884a0", "#946f8d", "#b793af"] },
    wall: "#6d62ad",
    cap: "#8f84cf",
    paper(c, x, y, w) {
      for (let row = 0; row < 4; row++) for (let at = 3 + (row % 2) * 4; at < w - 1; at += 8) {
        fill(c, "#8378c4", x + at, y + 4 + row * 6, 1, 3, x + at - 1, y + 5 + row * 6, 3, 1);
      }
    },
  },
  dev: {
    floor: { long: 52, colors: ["#bd895c", "#a5734a", "#cc9a6c"] },
    wall: "#3d5a7e",
    cap: "#5c7fa8",
    paper(c, x, y, w) {
      fill(c, "#4d6d94", x, y + 15, w, 1);
      for (let at = 4; at < w - 10; at += 16) fill(c, "#4d6d94", x + at, y + 18, 10, 1, x + at, y + 18, 1, 7, x + at + 9, y + 18, 1, 7);
    },
  },
};
