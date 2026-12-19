import { describe, expect, it } from "vitest";
import { flowReducer, initialState, STEPS, NAME_ERROR, NAME_TOO_LONG, type FlowState } from "./flow-state";

const at = (step: FlowState["step"], name = "patrick"): FlowState => ({ ...initialState(name), step });

describe("flowReducer", () => {
  it("starts on the welcome step with brand defaults", () => {
    const s = initialState("patrick");
    expect(s.step).toBe("welcome");
    expect(s.draft).toEqual({ name: "patrick", accent: "violet", avatar: "leaf", useFor: [], timeZone: "", wakeMinutes: 420, sleepNeedMinutes: 480 });
    expect(s.error).toBeNull();
  });

  it("walks forward through every step in order", () => {
    let s = initialState("patrick");
    const seen = [s.step];
    for (let i = 0; i < STEPS.length - 1; i++) {
      s = flowReducer(s, { type: "next" });
      seen.push(s.step);
      expect(s.dir).toBe(1);
    }
    expect(seen).toEqual([...STEPS]);
  });

  it("stays on the last step when next is pressed there", () => {
    expect(flowReducer(at("assistant"), { type: "next" }).step).toBe("assistant");
  });

  it.each(["", "   "])("blocks next on the name step for the name %j", (name) => {
    const s = flowReducer(at("name", name), { type: "next" });
    expect(s.step).toBe("name");
    expect(s.error).toBe(NAME_ERROR);
  });

  it("blocks next on the name step when the trimmed name is over 80 characters", () => {
    const s = flowReducer(at("name", "a".repeat(81)), { type: "next" });
    expect(s.step).toBe("name");
    expect(s.error).toBe(NAME_TOO_LONG);
  });

  it("lets an 80 character name through, ignoring surrounding spaces", () => {
    expect(flowReducer(at("name", "  " + "a".repeat(80) + "  "), { type: "next" }).step).toBe("card");
  });

  it("clears the error when the draft changes", () => {
    const blocked = flowReducer(at("name", ""), { type: "next" });
    const s = flowReducer(blocked, { type: "set", patch: { name: "Pat" } });
    expect(s.error).toBeNull();
    expect(s.draft.name).toBe("Pat");
  });

  it("goes back with direction -1, and does nothing on the first step", () => {
    const s = flowReducer(at("card"), { type: "back" });
    expect(s.step).toBe("name");
    expect(s.dir).toBe(-1);
    expect(flowReducer(at("welcome"), { type: "back" }).step).toBe("welcome");
  });

  it("asks about your rhythm after the areas, tours the studio, and ends on the optional assistant step", () => {
    expect(STEPS).toEqual(["welcome", "name", "card", "world", "rhythm", "studio", "assistant"]);
    expect(flowReducer(at("world"), { type: "next" }).step).toBe("rhythm");
    expect(flowReducer(at("rhythm"), { type: "next" }).step).toBe("studio");
    expect(flowReducer(at("studio"), { type: "next" }).step).toBe("assistant");
  });

  it("keeps the wake time and sleep goal chosen on the rhythm step", () => {
    const s = flowReducer(at("rhythm"), { type: "set", patch: { wakeMinutes: 360, sleepNeedMinutes: 540, timeZone: "Asia/Manila" } });
    expect(s.draft).toMatchObject({ wakeMinutes: 360, sleepNeedMinutes: 540, timeZone: "Asia/Manila" });
  });
});
