import { describe, expect, it, vi } from "vitest";
vi.mock("@/app/actions/sleep", () => ({ pingActivity: vi.fn() }));
import { shouldPing } from "./activity-ping";

describe("shouldPing", () => {
  const t = 1_800_000_000_000;
  it("pings a visible tab at most once every 10 minutes", () => {
    expect(shouldPing(null, t, true)).toBe(true);
    expect(shouldPing(t, t + 9 * 60_000, true)).toBe(false);
    expect(shouldPing(t, t + 10 * 60_000, true)).toBe(true);
  });
  it("never pings a hidden tab", () => {
    expect(shouldPing(null, t, false)).toBe(false);
  });
});
