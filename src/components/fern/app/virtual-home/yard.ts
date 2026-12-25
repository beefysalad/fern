/** What is around the home: grass, trees, a path and the front of the house. Fern's own art, like the furniture. */
import { fill, glow, type Pen } from "./art";
import type { Light } from "./day";
import { FRONT, SIZE } from "./map";

/** How far the grass goes past the house on each side, enough for a wide screen with the whole map on it. */
export const YARD = { x: 300, y: 170 };
export const GRASS = "#cdebc8";
/** The outline of the house itself. */
export const EDGE = "#5b6280";
const SHADE = "#7fb98d66";

function disc(c: Pen, color: string, cx: number, cy: number, r: number) {
  for (let y = -r; y <= r; y++) {
    const half = Math.round(Math.sqrt(r * r - y * y));
    fill(c, color, cx - half, cy + y, half * 2, 1);
  }
}

type Leaves = readonly [line: string, dark: string, mid: string, light: string];
const GREENS: readonly Leaves[] = [["#3b7a4a", "#4f9a54", "#6cbd62", "#9bdc80"], ["#2f6f58", "#3f8a68", "#5aa97c", "#86ca99"], ["#5d7f3a", "#7ba348", "#9cc45c", "#c5e084"]];

/** A round tree. The point is the foot of its trunk. */
function tree(c: Pen, x: number, y: number, r: number, [line, dark, mid, light]: Leaves) {
  disc(c, SHADE, x + 4, y - 1, Math.round(r * 0.6));
  fill(c, "#6b4a3c", x - 4, y - 16, 8, 17);
  fill(c, "#94694f", x - 3, y - 16, 6, 16);
  fill(c, "#b98a68", x - 3, y - 16, 2, 16);
  const cy = y - 12 - r, side = Math.round(r * 0.55), low = Math.round(r * 0.25), small = Math.round(r * 0.62);
  const puffs = [[-side, low, small], [side, low, small], [0, -low, Math.round(r * 0.8)]];
  // One color at a time over all three, so they read as one crown.
  for (const [dx, dy, size] of puffs) disc(c, line, x + dx, cy + dy, size + 1);
  for (const [dx, dy, size] of puffs) disc(c, dark, x + dx, cy + dy, size);
  for (const [dx, dy, size] of puffs) disc(c, mid, x + dx - 1, cy + dy - 2, size - 2);
  for (const [dx, dy, size] of puffs) disc(c, light, x + dx - Math.round(size * 0.3), cy + dy - Math.round(size * 0.4), Math.round(size * 0.45));
  for (let i = 0; i < 12; i++) fill(c, i % 2 ? light : dark, Math.floor(x - r * 0.8 + ((i * 37) % 100) * r * 0.016), Math.floor(cy - r * 0.5 + ((i * 53) % 100) * r * 0.01), 2, 1);
}

function pine(c: Pen, x: number, y: number, tall: number) {
  disc(c, SHADE, x + 3, y - 1, 10);
  fill(c, "#6b4a3c", x - 3, y - 9, 6, 10);
  fill(c, "#94694f", x - 2, y - 9, 4, 9);
  for (let tier = 0; tier < 3; tier++) {
    const top = Math.floor(y - tall + tier * tall * 0.24), high = Math.floor(tall * 0.4), wide = 7 + tier * 4;
    for (let row = 0; row <= high; row++) {
      const half = Math.max(1, Math.round((row / high) * wide)) - (row % 5 === 4 ? 2 : 0);
      fill(c, "#2f6350", x - half - 1, top + row, half * 2 + 2, 1);
      if (row === high) continue;
      fill(c, "#478a68", x - half, top + row, half * 2, 1);
      fill(c, "#68ab7f", x - half, top + row, Math.ceil(half * 0.7), 1);
    }
    fill(c, "#2f6350", x - wide + 1, top + high + 1, wide * 2 - 2, 1);
  }
}

/** Where they stand. The last number is a round tree's color, or null for a pine. */
type Tree = readonly [x: number, y: number, size: number, green: number | null];
const NEAR: readonly Tree[] = [
  [-46, 74, 54, null], [-26, 108, 44, null], [-64, 190, 25, 0], [-34, 262, 50, null], [-70, 330, 27, 1], [-30, 372, 17, 2], [-52, 440, 56, null], [-24, 494, 21, 0],
  [630, 70, 23, 0], [664, 134, 56, null], [626, 178, 46, null], [650, 268, 24, 2], [628, 338, 52, null], [668, 372, 26, 1], [630, 446, 20, 0], [672, 494, 54, null],
  [60, -10, 44, null], [120, -6, 17, 0], [330, -8, 18, 1], [392, -10, 42, null], [540, -8, 17, 2],
  [96, 522, 17, 2], [196, 530, 46, null], [420, 526, 18, 1], [498, 534, 44, null], [560, 528, 18, 0],
];
/** More of them further out. The same every time. */
function far(): Tree[] {
  const trees: Tree[] = [];
  let n = 7;
  const next = (from: number, span: number) => Math.floor(from + ((n = (n * 73 + 41) % 997) / 997) * span);
  for (let i = 0; i < 46; i++) {
    const x = next(10 - YARD.x, SIZE.w + YARD.x * 2 - 20), y = next(60 - YARD.y, SIZE.h + YARD.y * 2 - 70);
    if (x > -100 && x < SIZE.w + 100 && y > -60 && y < SIZE.h + 130) continue;
    trees.push(i % 3 ? [x, y, 17 + (i % 9), (i % 4) % 3] : [x, y, 44 + (i % 12), null]);
  }
  return trees;
}

/** From the top left of the grass. */
export function paintYard(c: Pen) {
  const w = SIZE.w + YARD.x * 2, h = SIZE.h + YARD.y * 2, foot = SIZE.h + FRONT;
  fill(c, GRASS, -YARD.x, -YARD.y, w, h);
  for (let i = 0, n = 3; i < 900; i++) {
    n = (n * 7919 + 13) % 100003;
    const x = (n % w) - YARD.x, y = (((n * 31) % 100003) % h) - YARD.y;
    if (i % 9) fill(c, i % 2 ? "#b3dcae" : "#dff5d8", x, y, 1, 2, x + 2, y - 1, 1, 3, x + 4, y, 1, 2);
    else {
      fill(c, ["#ffffff", "#f7b7cf", "#ffe08a"][(i / 9) % 3], x, y, 3, 1, x + 1, y - 1, 1, 3);
      fill(c, "#f0a94a", x + 1, y, 1, 1);
    }
  }
  // Stepping stones to the front door.
  for (let y = foot; y < SIZE.h + YARD.y; y += 11) {
    const x = 279 + ((y * 7) % 5);
    fill(c, "#b9ab98", x, y, 32, 9);
    fill(c, "#e9dfd0", x, y, 32, 7);
    fill(c, "#f6efe4", x + 1, y, 30, 1);
  }
  fill(c, SHADE, 4, foot, SIZE.w + 4, 6, SIZE.w, 8, 7, foot - 8);
  for (const [x, y, size, green] of [...NEAR, ...far()].sort((a, b) => a[1] - b[1])) if (green === null) pine(c, x, y, size); else tree(c, x, y, size, GREENS[green]);
}

const LIGHTS: Record<Light, readonly [outside: string, inside: string] | null> = { morning: ["#ffc98a2e", "#ffc98a12"], day: null, sunset: ["#ff7a4a45", "#ff8a5a1c"], night: ["#14164f96", "#1a184a52"] };
/** Further than any screen reaches. */
const FAR = 5000;
/** The light over the yard and the front of the house, at this time of day. */
export function lightYard(c: Pen, light: Light) {
  const colors = LIGHTS[light];
  if (!colors) return;
  c.fillStyle = colors[0];
  c.beginPath();
  c.rect(-FAR, -FAR, FAR * 2, FAR * 2);
  c.rect(0, 0, SIZE.w, SIZE.h);
  c.fill("evenodd");
  // Someone is home.
  if (light !== "morning") for (const x of WINDOWS) for (const pane of PANES) fill(c, "#ffe3a0", x + pane, SIZE.h + 6, 14, 12);
}
/** The light in the rooms, with the lamps on after dark. */
export function lightRooms(c: Pen, light: Light, lamps: readonly { x: number; y: number; reach: number }[]) {
  const colors = LIGHTS[light];
  if (!colors) return;
  fill(c, colors[1], 0, 0, SIZE.w, SIZE.h);
  if (light !== "morning") for (const { x, y, reach } of lamps) for (let i = 0; i < 2; i++) glow(c, x, y, reach);
}

const WINDOWS = [38, 118, 208, 340, 420, 500], PANES = [2, 17, 32];
/** The outside wall under the rooms, with its windows and the door. */
export function paintFront(c: Pen) {
  const y = SIZE.h, w = SIZE.w;
  fill(c, EDGE, 0, y, w, FRONT);
  fill(c, "#f4ede4", 1, y, w - 2, FRONT - 1);
  fill(c, "#ddd2c6", 1, y, w - 2, 2, 1, y + FRONT - 5, w - 2, 4);
  for (const x of WINDOWS) {
    fill(c, EDGE, x, y + 4, 48, 16);
    fill(c, "#ffffff", x + 1, y + 5, 46, 14);
    for (const pane of PANES) {
      fill(c, "#9ed8f0", x + pane, y + 6, 14, 12);
      fill(c, "#d3f0fb", x + pane + 2, y + 6, 3, 12);
    }
  }
  fill(c, EDGE, 284, y + 1, 26, FRONT - 1);
  fill(c, "#a877d8", 285, y + 2, 24, FRONT - 2);
  fill(c, "#c39ceb", 285, y + 2, 24, 1);
  fill(c, "#8c5bc0", 288, y + 6, 8, 17, 299, y + 6, 8, 17);
  fill(c, "#ffe08a", 305, y + 14, 2, 2);
}
