import { expect, it, vi } from "vitest";
vi.mock("@/app/actions/spotify", () => ({ startSpotify: vi.fn(), endSpotify: vi.fn() }));
vi.mock("@/components/query-keys", () => ({ qk: {} }));
vi.mock("../store", () => ({ useFern: vi.fn() }));
vi.mock("./account", () => ({ useAccountDay: vi.fn() }));
import type { Listening } from "@/lib/fern/listening";
import { askAgain } from "./listening";

const next = (data: Listening | undefined, status = "success") => askAgain({ state: { data, status } } as Parameters<typeof askAgain>[0]);
it("asks again only while connected, and waits as long as Spotify wants", () => {
  expect(next({ state: "on", song: null })).toBe(15_000);
  expect(next({ state: "busy", waitMs: 40_000 })).toBe(40_000);
  for (const state of ["off", "none", "reconnect", "denied"] as const) expect(next({ state })).toBe(false);
  expect(next(undefined, "error")).toBe(60_000);
  expect(next(undefined, "pending")).toBe(false);
});
