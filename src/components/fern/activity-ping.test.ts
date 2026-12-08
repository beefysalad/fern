import { describe, expect, it, vi } from "vitest";
vi.mock("@/app/actions/sleep", () => ({ pingActivity: vi.fn() }));
import { shouldPing } from "./activity-ping";

describe("shouldPing", () => {
  const t = 1_800_000_000_000;
  it("pings a visible tab someone just used, at most once every 10 minutes", () => {
    expect(shouldPing(null, t, true, t)).toBe(true);
    expect(shouldPing(t, t + 9 * 60_000, true, t + 9 * 60_000)).toBe(false);
    expect(shouldPing(t, t + 10 * 60_000, true, t + 10 * 60_000)).toBe(true);
  });
  it("never pings a hidden tab", () => {
    expect(shouldPing(null, t, false, t)).toBe(false);
  });
  it("does not count a tab left open with nobody touching it", () => {
    expect(shouldPing(null, t, true, null)).toBe(false);
    expect(shouldPing(null, t, true, t - 11 * 60_000)).toBe(false);
  });
});
