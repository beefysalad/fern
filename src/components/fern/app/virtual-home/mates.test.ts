import { expect, it } from "vitest";
import { canStand, roomAt } from "./map";
import { HOMES, isTyping, mateAt, matesNow, SEATS, stepMates, stroll, STROLLS, type MateState } from "./mates";

const claude = (busy: boolean): MateState => ({ desk: "left", look: "claude", busy });

it("only goes where there is room to stand, in the office", () => {
  for (const [x, y] of [...Object.values(SEATS), ...Object.values(HOMES), ...STROLLS]) {
    expect(canStand(x, y), `${x},${y}`).toBe(true);
    expect(roomAt(x, y)?.id).toBe("office");
  }
});
it("is at the desk or at rest at once when it is new, and walks there when that changes", () => {
  const [at] = matesNow([], [claude(true)], false);
  expect(at).toMatchObject({ x: 236, y: 92, path: [] });
  expect(isTyping(at)).toBe(true);
  let [mate] = matesNow([], [claude(false)], false);
  expect(isTyping(mate)).toBe(false);
  [mate] = matesNow([mate], [claude(true)], false);
  expect(mate.path.length).toBeGreaterThan(0);
  expect(isTyping(mate)).toBe(false);
  for (let i = 0; i < 200; i++) stepMates([mate], 0.05);
  expect(isTyping(mate)).toBe(true);
  expect(matesNow([mate], [claude(true)], false)[0]).toBe(mate);
});
it("does not walk with less motion, and is gone once disconnected", () => {
  const before = matesNow([], [claude(false)], true);
  expect(matesNow(before, [claude(true)], true)[0]).toMatchObject({ x: 236, y: 92, path: [] });
  expect(matesNow(before, [], false)).toEqual([]);
});
it("strolls only when it has nothing to do", () => {
  const mates = matesNow([], [claude(true), { desk: "right", look: "codex", busy: false }], false);
  stroll(mates, () => 0);
  expect(mates.map((m) => m.path.length > 0)).toEqual([false, true]);
  stroll(matesNow([], [claude(true)], false), () => 0);
});
it("finds who a click is on", () => {
  const mates = matesNow([], [claude(false)], false), [x, y] = HOMES.left;
  expect(mateAt(mates, x, y - 10)).toBe(mates[0]);
  expect(mateAt(mates, x + 20, y - 10)).toBeUndefined();
});
