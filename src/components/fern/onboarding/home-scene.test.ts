import { describe, expect, it } from "vitest";
import { canStand } from "../app/virtual-home/map";
import { initialState } from "./flow-state";
import { bedtime, sceneFor, TOUR } from "./home-scene";

const { draft } = initialState("Pat");
const scene = (step: Parameters<typeof sceneFor>[0], patch = {}, assistant: "claude" | "codex" | null = null) => sceneFor(step, { ...draft, ...patch }, assistant);

describe("what the home shows", () => {
  it("shows the whole home first and on the tour, and one room in between", () => {
    expect((["welcome", "you", "life", "rhythm", "tour", "assistant"] as const).map((s) => scene(s).whole)).toEqual([true, false, false, false, true, false]);
  });
  it("writes one line on the whiteboard for each first task", () => {
    expect(scene("welcome").day.board).toEqual([]);
    expect(scene("life", { useFor: ["work", "health"] }).day.board).toEqual([false, false, false]);
  });
  it("goes to bed with the light of that bedtime, also for a night shift", () => {
    expect(scene("rhythm")).toMatchObject({ inBed: true, day: { light: "night" } });
    expect(scene("rhythm", { wakeMinutes: 1020 }).day.light).toBe("day");
  });
  it("wakes up in the light of the wake time", () => {
    expect(scene("tour")).toMatchObject({ inBed: false, day: { light: "morning" } });
  });
  it("only has an assistant at its desk once one is picked", () => {
    expect(scene("assistant").mates).toEqual([]);
    expect(scene("assistant", {}, "codex").mates).toEqual([{ desk: "left", look: "codex", busy: true }]);
    expect(scene("tour", {}, "codex").mates).toEqual([]);
  });
  it("does not show anything as earned yet", () => {
    expect(scene("tour").day).toMatchObject({ cups: 0, epics: 0, books: 0 });
  });
});
it("counts a bedtime back over midnight", () => {
  expect(bedtime({ wakeMinutes: 420, sleepNeedMinutes: 480 })).toBe(1380);
  expect(bedtime({ wakeMinutes: 1020, sleepNeedMinutes: 480 })).toBe(540);
});
it("only sends the character where it can stand", () => {
  for (const { id, spot } of TOUR) expect(canStand(...spot), id).toBe(true);
});
