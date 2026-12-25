/** The cat or dog: what it does with its day, and how it is drawn. It has a life of its own and only comes to you now and then. */
import type { PetKind } from "@/lib/fern/home-look";
import { fill, type Pen } from "./art";
import { roomAt, ROOMS } from "./map";
import { canStandNear, findPath, step, type Point, type Walker } from "./walk";

export type Pet = Walker & { kind: PetKind; napping: boolean; /** What it does once it gets where it is going. */ then: "sit" | "nap"; /** Seconds left of the heart over it. */ heart: number };

/** Where it likes to nap: on the rugs, mostly. One for each room, in the order of the rooms. */
export const NAPS: readonly Point[] = [[116, 132], [284, 140], [500, 124], [100, 356], [308, 384], [484, 384], [220, 236]];
/** Next to the bed, for when you sleep. */
export const BEDSIDE: Point = [84, 94];
const HEART = 1.6;

/** A new pet is napping in the room you are in, so you see it at once. Beside you if you are standing in its place. */
export function newPet(kind: PetKind, me: { x: number; y: number }): Pet {
  const spot = NAPS[Math.max(0, ROOMS.findIndex((r) => r === roomAt(me.x, me.y)))];
  const [x, y] = Math.hypot(spot[0] - me.x, spot[1] - me.y) < 18 ? canStandNear(me) : spot;
  return { kind, x, y, facing: "right", moving: false, path: [], napping: true, then: "nap", heart: 0 };
}

const go = (pet: Pet, to: Point, then: Pet["then"]) => Object.assign(pet, { path: findPath([pet.x, pet.y], to), then, napping: false });

/** Picks what it does next, and says how many seconds to leave it there after. `random` is from 0 up to 1. */
export function nextWhim(pet: Pet, me: { x: number; y: number }, random: () => number): number {
  const mood = random(), pick = (all: readonly Point[]) => all[Math.floor(random() * all.length)];
  if (mood < 0.45) {
    go(pet, pick(NAPS), "nap");
    return 40 + random() * 50;
  }
  if (mood < 0.85) {
    go(pet, pick(ROOMS.map((r) => r.spot)), "sit");
    return 12 + random() * 18;
  }
  go(pet, canStandNear(me), "sit");
  return 10 + random() * 10;
}

export const toBedside = (pet: Pet) => void go(pet, BEDSIDE, "nap");
/** Whether it is there, or on its way. */
export function atBedside(pet: Pet): boolean {
  const [x, y] = pet.path.at(-1) ?? [pet.x, pet.y];
  return Math.hypot(x - BEDSIDE[0], y - BEDSIDE[1]) < 8;
}

/** It wakes up, sits and shows a heart. */
export const cuddle = (pet: Pet) => void Object.assign(pet, { heart: HEART, path: [], napping: false, moving: false });

const NO_KEYS = new Set<never>();
/** Moves it for `dt` seconds, slower than you. Says whether there is anything to draw. */
export function stepPet(pet: Pet, dt: number): boolean {
  const walked = pet.path.length > 0;
  step(pet, NO_KEYS, dt * 0.6);
  if (walked && !pet.path.length) pet.napping = pet.then === "nap";
  pet.heart = Math.max(0, pet.heart - dt);
  return pet.moving || pet.path.length > 0 || pet.heart > 0;
}

export const petAt = (pet: Pet | null, x: number, y: number): boolean => !!pet && Math.abs(x - pet.x) <= 11 && y <= pet.y + 4 && y >= pet.y - 17;

// Drawn as letters, one for each pixel. A dot is nothing; the other letters are the colors.
const COLORS: Record<PetKind, Record<string, string>> = {
  cat: { o: "#6b4632", a: "#f0a75c", b: "#d27f38", w: "#fff4e4", e: "#3b2a3f", p: "#f58aa0" },
  dog: { o: "#6d5140", a: "#fbe7c8", b: "#b98052", w: "#ffffff", e: "#33263a", p: "#e8505b" },
};
export const POSES: Record<PetKind, Record<"walk" | "sit" | "nap", readonly string[]>> = {
  cat: {
    walk: ["............o..o.", "...........oaooao", "..o........oaaaao", ".oao.......oaeaeo", ".oao.......oaaapo", ".oao..oooooowwwo.", "..oaooababaaaao..", "..oaaabababaao...", "...oaaaaaaaao....", "...oawaaaawao....", "...oao.oo.oao....", "...oo...o.oo....."],
    sit: ["..o....o....", ".oao..oao...", ".oaaooaao...", ".oaaaaaao...", ".oaeaaeao...", ".oawppwao...", "..oawwao..o.", "..oaaaao.oao", ".obawwabo.ao", ".oaawwaaooao", ".obawwabaao.", ".owwoowwoo.."],
    nap: ["....ooooo.....", "..oobabaaoo...", ".oababababao..", ".oaaaaaaaaaoo.", "oaaaaaaaoaaoao", "oawaaaaoaaaaao", ".oaaaaaoaoaoo.", "..ooooooooo..."],
  },
  dog: {
    walk: ["...........oooo...", "..........oaaaaoo.", ".o.......obbaeaaao", "oao......obbaaaaeo", "oao......obbawwwo.", ".oaooooooobawwoo..", "..oaaabbaaapppo...", "..oaabbbbaaaao....", "..oaaabbaaaawo....", "..oaaooooooaao....", "..oao.....oao.....", "..ooo.....ooo....."],
    sit: ["...ooooo....", "..oaaaaao...", ".obaaaaabo..", ".obeaaaebo..", ".obawewabo..", ".oboawaobo..", "..opppppo.o.", "..oaawaao.oo", ".oaawwwaaoao", ".oabwwwaaao.", ".oabwwwaaao.", ".owwooowwo.."],
    nap: ["...ooooooo....", ".ooabbbaaaoo..", "oaabbbbbaaaao.", "oaaabbbaaobbao", "oaaaaaaaobaaao", "oawwaaaaobeeao", ".oaaaaaaowwwo.", "..oooooooooo.."],
  },
};

export function drawPet(c: Pen, pet: Pet, { time, calm }: { time: number; calm: boolean }) {
  const rows = POSES[pet.kind][pet.moving ? "walk" : pet.napping ? "nap" : "sit"], colors = COLORS[pet.kind], wide = rows[0].length;
  const swing = pet.moving && !calm ? Math.floor(time * 8) % 2 : 0, x = Math.round(pet.x) - (wide >> 1), y = Math.round(pet.y) - rows.length - swing;
  fill(c, "#4a3f6030", x + 2, Math.round(pet.y) - 1, wide - 4, 2);
  rows.forEach((row, r) => {
    // The last two rows are the legs, which cross while it walks.
    for (let i = 0; i < wide; i++) {
      const color = colors[row[pet.facing === "left" ? wide - 1 - i : i]];
      if (color) fill(c, color, x + i + (swing && r > 9 ? (i < wide / 2 ? 1 : -1) : 0), y + r, 1, 1);
    }
  });
  if (!pet.heart) return;
  const hx = Math.round(pet.x) - 4, hy = y - 12 - (calm ? 0 : Math.round((HEART - pet.heart) * 6));
  fill(c, "#ffffff", hx - 1, hy - 1, 9, 5, hx, hy + 4, 7, 2, hx + 2, hy + 6, 3, 1);
  fill(c, "#ee4f7b", hx, hy, 3, 3, hx + 4, hy, 3, 3, hx, hy + 1, 7, 2, hx + 1, hy + 3, 5, 1, hx + 2, hy + 4, 3, 1, hx + 3, hy + 5, 1, 1);
}
