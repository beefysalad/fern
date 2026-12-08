import { describe, expect, it } from "vitest";
import { shouldAnnounce, titleFor } from "./flow-clock";

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("flow clock", () => {
  it("announces each end once, across tabs sharing storage", () => {
    const store = memory();
    expect(shouldAnnounce("end", "a", store)).toBe(true);
    expect(shouldAnnounce("end", "a", store)).toBe(false);
    expect(shouldAnnounce("end", "b", store)).toBe(true);
    expect(shouldAnnounce("break", "a", store)).toBe(true);
  });

  it("puts the countdown in the tab title", () => {
    expect(titleFor(1_122_000, false, "Fern")).toBe("18:42 · Flow");
    expect(titleFor(192_000, true, "Fern")).toBe("Break 3:12 · Flow");
    expect(titleFor(null, false, "Fern")).toBe("Fern");
  });
});
