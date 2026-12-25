import { describe, expect, it } from "vitest";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import { flowReducer, initialState, landOn, NAME_ERROR, NAME_TOO_LONG, stepsFor, type FlowState } from "./flow-state";

const at = (step: FlowState["step"], name = "patrick"): FlowState => ({ ...initialState(name), step });
const walk = (wide: boolean) => {
  let s = initialState("patrick");
  const seen = [s.step];
  for (let i = 1; i < stepsFor(wide).length; i++) {
    s = flowReducer(s, { type: "next", wide });
    seen.push(s.step);
  }
  return { s, seen };
};

describe("the steps", () => {
  it("walks through the home on a computer, and ends on the optional assistant", () => {
    expect(walk(true).seen).toEqual(["welcome", "you", "life", "rhythm", "tour", "assistant"]);
  });
  it("leaves out the character, the rooms and the assistant on a phone", () => {
    expect(walk(false).seen).toEqual(["welcome", "life", "rhythm", "pages"]);
  });
  it.each([
    ["you", false, "life"], ["tour", false, "pages"], ["assistant", false, "pages"], ["pages", true, "tour"],
    ["life", false, "life"], ["rhythm", true, "rhythm"],
  ] as const)("lands from %s near the same place when the window crosses the width (wide: %s)", (from, wide, to) => {
    expect(landOn(from, wide)).toBe(to);
  });
  it("goes on and back from where it landed", () => {
    expect(flowReducer(at("you"), { type: "next", wide: false }).step).toBe("rhythm");
    expect(flowReducer(at("assistant"), { type: "back", wide: false }).step).toBe("rhythm");
    expect(flowReducer(at("pages"), { type: "next", wide: true }).step).toBe("assistant");
  });
});

describe("flowReducer", () => {
  it("starts on the welcome step with brand defaults, and no character", () => {
    const s = initialState("patrick");
    expect(s.step).toBe("welcome");
    expect(s.draft).toEqual({ name: "patrick", accent: "violet", useFor: [], timeZone: "", wakeMinutes: 420, sleepNeedMinutes: 480 });
    expect(s.error).toBeNull();
  });
  it("stays on the last step when next is pressed there", () => {
    expect(flowReducer(at("assistant"), { type: "next", wide: true }).step).toBe("assistant");
    expect(flowReducer(at("pages"), { type: "next", wide: false }).step).toBe("pages");
  });
  it.each([["", NAME_ERROR], ["   ", NAME_ERROR], ["a".repeat(81), NAME_TOO_LONG]])("does not go past the name %j", (name, error) => {
    expect(flowReducer(at("welcome", name), { type: "next", wide: true })).toMatchObject({ step: "welcome", error });
  });
  it("lets an 80 character name through, ignoring surrounding spaces", () => {
    expect(flowReducer(at("welcome", "  " + "a".repeat(80) + "  "), { type: "next", wide: true }).step).toBe("you");
  });
  it("clears the error when the draft changes", () => {
    const blocked = flowReducer(at("welcome", ""), { type: "next", wide: true });
    const s = flowReducer(blocked, { type: "set", patch: { name: "Pat" } });
    expect(s.error).toBeNull();
    expect(s.draft.name).toBe("Pat");
  });
  it("goes back with direction -1, and does nothing on the first step", () => {
    expect(flowReducer(at("life"), { type: "back", wide: true })).toMatchObject({ step: "you", dir: -1 });
    expect(flowReducer(at("welcome"), { type: "back", wide: true }).step).toBe("welcome");
  });
  it("counts going on from the character as choosing it, also the usual one", () => {
    expect(walk(true).s.draft.homeLook).toEqual(USUAL_LOOK);
    const dressed = flowReducer(at("you"), { type: "set", patch: { homeLook: { ...USUAL_LOOK, pet: "dog" } } });
    expect(flowReducer(dressed, { type: "next", wide: true }).draft.homeLook?.pet).toBe("dog");
  });
  it("never chooses a character for someone on a phone", () => {
    expect(walk(false).s.draft.homeLook).toBeUndefined();
  });
});

it("ignores a second press that came from the step before", () => {
  const you = flowReducer(initialState("Sam"), { type: "next", wide: true, from: "welcome" });
  expect(you.step).toBe("you");
  expect(flowReducer(you, { type: "next", wide: true, from: "welcome" })).toBe(you);
  expect(flowReducer(you, { type: "next", wide: true, from: "you" }).step).toBe("life");
});
