import { expect, it } from "vitest";
import { canStand, roomAt, ROOMS } from "./map";
import { atBedside, BEDSIDE, cuddle, NAPS, newPet, nextWhim, petAt, POSES, stepPet, toBedside, type Pet } from "./pet";

const me = { x: ROOMS[0].spot[0], y: ROOMS[0].spot[1] };
const settle = (pet: Pet) => { for (let i = 0; i < 60 * 40 && stepPet(pet, 1 / 60); i++) if (!canStand(pet.x, pet.y)) throw new Error("Inside something"); };
/** The same numbers every time. */
const numbers = (n = 7) => () => (n = (n * 16807) % 2147483647) / 2147483647;

it("can stand at every place it naps, one in each room", () => {
  expect(NAPS.map(([x, y]) => roomAt(x, y)?.id)).toEqual(ROOMS.map((r) => r.id));
  for (const spot of [...NAPS, BEDSIDE]) expect(canStand(...spot)).toBe(true);
});
it("starts asleep in the room you are in", () => {
  for (const { spot: [x, y], id } of ROOMS) {
    const pet = newPet("cat", { x, y });
    expect([roomAt(pet.x, pet.y)?.id, pet.napping]).toEqual([id, true]);
  }
});
it("is never hidden behind you at the start", () => {
  for (const [x, y] of NAPS) {
    const pet = newPet("cat", { x, y });
    expect(Math.hypot(pet.x - x, pet.y - y)).toBeGreaterThan(12);
    expect(canStand(pet.x, pet.y)).toBe(true);
  }
});
it("has a life of its own: it naps, sits in other rooms, and comes to you only now and then", () => {
  const pet = newPet("dog", me), random = numbers(), seen = new Set<string>();
  let toYou = 0, naps = 0;
  for (let i = 0; i < 300; i++) {
    const wait = nextWhim(pet, me, random);
    expect(wait).toBeGreaterThanOrEqual(10);
    settle(pet);
    expect(pet.path).toEqual([]);
    seen.add(roomAt(pet.x, pet.y)?.id ?? "doorway");
    if (pet.napping) naps++;
    if (Math.hypot(pet.x - me.x, pet.y - me.y) < 28 && !pet.napping) toYou++;
  }
  expect(seen).toEqual(new Set(ROOMS.map((r) => r.id)));
  expect(naps).toBeGreaterThan(90);
  expect(toYou).toBeGreaterThan(15);
  expect(toYou).toBeLessThan(110);
});
it("goes to the bedside to sleep", () => {
  const pet = newPet("cat", { x: ROOMS[5].spot[0], y: ROOMS[5].spot[1] });
  expect(atBedside(pet)).toBe(false);
  toBedside(pet);
  expect(atBedside(pet)).toBe(true);
  settle(pet);
  expect([atBedside(pet), pet.napping]).toEqual([true, true]);
});
it("stops for a heart when you press it, and only when you press it", () => {
  const pet = newPet("cat", me);
  expect([petAt(pet, pet.x, pet.y - 6), petAt(pet, pet.x + 30, pet.y), petAt(null, 0, 0)]).toEqual([true, false, false]);
  cuddle(pet);
  expect([pet.napping, stepPet(pet, 1)]).toEqual([false, true]);
  expect(stepPet(pet, 1)).toBe(false);
});
it("is drawn from rows of the same width, with colors for every letter", () => {
  for (const poses of Object.values(POSES)) for (const rows of Object.values(poses)) {
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    expect(rows.join("")).toMatch(/^[.oabwep]+$/);
  }
});
