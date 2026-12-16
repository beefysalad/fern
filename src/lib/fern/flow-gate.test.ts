import { describe, expect, it, vi } from "vitest";
import { createFlowGate } from "./flow-gate";

describe("createFlowGate", () => {
  it("lets one start/finish/discard through at a time", () => {
    const g = createFlowGate();
    expect(g.tryBegin("start")).toBe(true);
    expect(g.tryBegin("start")).toBe(false);
    expect(g.tryBegin("finish")).toBe(false);
    expect(g.tryBegin("discard")).toBe(false);
    g.end();
    expect(g.tryBegin("finish")).toBe(true);
    g.end();
    expect(g.tryBegin("discard")).toBe(true);
  });
  it("busy mirrors state and subscribers hear begin and end", () => {
    const g = createFlowGate();
    const cb = vi.fn();
    const off = g.subscribe(cb);
    expect(g.busy()).toBe(false);
    g.tryBegin("start");
    expect(g.busy()).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
    g.tryBegin("start");
    expect(cb).toHaveBeenCalledTimes(1);
    g.end();
    expect(g.busy()).toBe(false);
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    g.tryBegin("start");
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
